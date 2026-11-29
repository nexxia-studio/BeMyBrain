import { createOwnerPool } from "./factories/core";
import { sweepOrphanFixtures } from "./factories/sweep-fixtures";

const SWEEP_TIMEOUT_MS = 10_000;

// Balaye les workspaces de fixture orphelins (plus d'une heure) avant la suite. Seulement si l'URL
// propriétaire de test est définie ; vitest.config.mts a déjà refusé une URL qui vise la production ou
// la branche locale. Au mieux : un échec est signalé par son étiquette et ne bloque jamais la suite.
export default async function setup(): Promise<void> {
  const ownerUrl = process.env.DATABASE_TEST_URL;
  if (!ownerUrl) return;
  // Branche éphémère de la CI : créée pour le run, aucun orphelin possible, et sa lenteur ferait perdre
  // le délai à chaque fois.
  if (process.env.GITHUB_ACTIONS) return;
  const pool = createOwnerPool(ownerUrl);
  let timer: NodeJS.Timeout | undefined;
  // Levé au délai : le balayage s'arrête entre deux workspaces (chacun dans sa transaction).
  const signal = { aborted: false };
  try {
    // Au mieux et borné : une base lente ou en veille ne retarde jamais la suite de plus de ce délai.
    const count = await Promise.race([
      sweepOrphanFixtures(pool, { signal }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          signal.aborted = true;
          reject(Object.assign(new Error("délai"), { code: "délai" }));
        }, SWEEP_TIMEOUT_MS);
      }),
    ]);
    if (count > 0)
      console.log(
        `Balayage : ${count} workspace(s) de fixture orphelin(s) supprimé(s).`,
      );
  } catch (error) {
    const tag = (error as { code?: unknown }).code;
    console.warn(
      `Balayage des fixtures ignoré (${typeof tag === "string" ? tag : "erreur"}).`,
    );
  } finally {
    clearTimeout(timer);
    signal.aborted = true;
    // Pas d'attente sur un pool bloqué : fermeture au mieux, bornée aussi.
    await Promise.race([
      pool.end().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 2_000).unref()),
    ]);
  }
}
