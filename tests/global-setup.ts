import { createOwnerPool } from "./factories/core";
import { sweepOrphanFixtures } from "./factories/sweep-fixtures";

// Balaye les workspaces de fixture orphelins (plus d'une heure) avant la suite. Seulement si l'URL
// propriétaire de test est définie ; vitest.config.mts a déjà refusé une URL qui vise la production ou
// la branche locale. Au mieux : un échec est signalé par son étiquette et ne bloque jamais la suite.
export default async function setup(): Promise<void> {
  const ownerUrl = process.env.DATABASE_TEST_URL;
  if (!ownerUrl) return;
  const pool = createOwnerPool(ownerUrl);
  try {
    const count = await sweepOrphanFixtures(pool);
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
    await pool.end().catch(() => undefined);
  }
}
