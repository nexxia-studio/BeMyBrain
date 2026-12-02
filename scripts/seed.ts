// Données de départ rejouables (ADR-005) : le workspace d'un propriétaire et ses contextes par défaut.
// Aucune donnée personnelle : le propriétaire vient de SEED_OWNER_USER_ID, le workspace porte un nom générique.
// Usage : `pnpm db:seed` (branche de DATABASE_URL). Production : par la CI uniquement (ADR-010).
import { pathToFileURL } from "node:url";

import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import type { AdminTx } from "../src/db/admin";
import { contexts, workspaceMembers, workspaces } from "../src/db/schema/core";
import { parseEnv, type EnvSource } from "../src/db/parse-env";
import { assertNotProductionTarget } from "../src/db/production-guard";
import { loadEnvFileIfPresent } from "../src/lib/load-env-file";
import { createStarterCategories } from "../src/modules/tasks/starter-categories";

export const DEFAULT_WORKSPACE_NAME = "BeMyBrain";

// Contenu utilisateur par défaut : non traduit.
export const DEFAULT_CONTEXTS = [
  { name: "Privé", kind: "private", position: 0, color: "neutral" },
  { name: "Trustup", kind: "pro", position: 1, color: "warm" },
  { name: "Nexxia", kind: "pro", position: 2, color: "indigo" },
] as const;

type SeedOptions = { ownerUserId: string };

/**
 * Ouvre une transaction et y exécute `fn` : withAdminTx en CLI, le même mécanisme sur la branche test en test.
 * Jamais `db.transaction` d'une base Drizzle posée sur un pool : sous tsx, elle n'ouvre aucune vraie transaction
 * (BRAIN-50, scripts/seed.test.ts).
 */
export type SeedTransaction = <T>(
  fn: (tx: AdminTx) => Promise<T>,
) => Promise<T>;

/**
 * Retrouve le workspace dont `ownerUserId` est owner, sinon le crée avec son appartenance owner
 * et les contextes par défaut. Rejouable : un second passage ne recrée pas le workspace ; il pose seulement les catégories de départ
 * manquantes d'un espace pro qui n'en a aucune.
 * Les contextes ne sont posés qu'à la création du workspace : un contexte renommé, réordonné
 * ou supprimé par l'utilisateur n'est jamais recréé ni remis en place.
 */
export async function seedWorkspace(
  transaction: SeedTransaction,
  { ownerUserId }: SeedOptions,
): Promise<{ workspaceId: string; created: boolean }> {
  return transaction(async (tx) => {
    // Deux seeds simultanés pour le même propriétaire : le second attend, puis retrouve le workspace.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${ownerUserId}, 0))`,
    );

    const [existing] = await tx
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, ownerUserId),
          eq(workspaceMembers.role, "owner"),
        ),
      )
      .orderBy(asc(workspaceMembers.createdAt))
      .limit(1);
    if (existing) {
      await seedStarterCategories(existing.workspaceId, tx);
      return { workspaceId: existing.workspaceId, created: false };
    }

    const [workspace] = await tx
      .insert(workspaces)
      .values({ name: DEFAULT_WORKSPACE_NAME })
      .returning({ id: workspaces.id });
    await tx.insert(workspaceMembers).values({
      workspaceId: workspace.id,
      userId: ownerUserId,
      role: "owner",
      locale: "fr",
    });
    await tx
      .insert(contexts)
      .values(
        DEFAULT_CONTEXTS.map((c) => ({ ...c, workspaceId: workspace.id })),
      );
    await seedStarterCategories(workspace.id, tx);
    return { workspaceId: workspace.id, created: true };
  });
}

/**
 * Catégories de départ de chaque espace pro, par la même fonction que le bouton de Réglages. Rejouable : elle ne
 * fait rien pour un espace qui a déjà une catégorie (renommée ou archivée comprise). Un espace pro sans liste de
 * départ (renommé, ajouté par l'utilisateur) est passé sans échec.
 * Le module ne charge ni `server-only` ni `next/*` : tsx n'en fournit pas (starter-categories.imports.test.ts).
 */
async function seedStarterCategories(
  workspaceId: string,
  tx: AdminTx,
): Promise<void> {
  const proContexts = await tx
    .select({ id: contexts.id })
    .from(contexts)
    .where(and(eq(contexts.workspaceId, workspaceId), eq(contexts.kind, "pro")))
    .orderBy(asc(contexts.position), asc(contexts.id));
  for (const { id } of proContexts) {
    try {
      await createStarterCategories(workspaceId, id, tx);
    } catch (error) {
      if (
        (error as { code?: unknown } | null)?.code === "no_starter_categories"
      )
        continue;
      throw error;
    }
  }
}

const seedEnvSchema = z.object({ SEED_OWNER_USER_ID: z.uuid() });

/**
 * Vérifie l'environnement du seed sans rien ouvrir : refuse la production hors plateforme
 * de confiance (même garde-fou que drizzle.config.ts) et exige un SEED_OWNER_USER_ID uuid.
 */
export function parseSeedEnv(source: EnvSource): { ownerUserId: string } {
  // withAdminTx lit toujours DATABASE_URL : une cible de migration ici ferait croire à un seed de la branche test.
  if (source.MIGRATION_TARGET) {
    throw new Error(
      "MIGRATION_TARGET n'est pas prise en charge par le seed : il vise toujours DATABASE_URL.",
    );
  }
  assertNotProductionTarget(source);
  return { ownerUserId: parseEnv(seedEnvSchema, source).SEED_OWNER_USER_ID };
}

const SQLSTATE = /^[0-9A-Z]{5}$/;

/**
 * Message d'échec du seed : générique (une erreur du pilote peut citer l'hôte ou l'utilisateur),
 * complété du SQLSTATE s'il existe, sur l'erreur ou sur sa cause (drizzle enveloppe l'erreur du pilote).
 */
export function seedFailureMessage(error: unknown): string {
  const base = "Seed en échec : erreur de la base, transaction annulée.";
  for (let e: unknown = error, depth = 0; e && depth < 3; depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && SQLSTATE.test(code)) {
      return `${base} SQLSTATE ${code}.`;
    }
    e = (e as { cause?: unknown }).cause;
  }
  return base;
}

async function main(): Promise<void> {
  loadEnvFileIfPresent();
  // Erreurs des garde-fous : messages maison, sans valeur de variable.
  const { ownerUserId } = parseSeedEnv(process.env);
  // Import après les garde-fous : le pool propriétaire ne s'ouvre qu'une fois la cible validée.
  const { endAdminPool, withAdminTx } = await import("../src/db/admin");
  try {
    const { created } = await seedWorkspace(withAdminTx, { ownerUserId });
    console.log(
      created
        ? "Seed : workspace et contextes créés."
        : "Seed : workspace déjà présent, rien à faire.",
    );
  } catch (error) {
    throw new Error(seedFailureMessage(error));
  } finally {
    await endAdminPool();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Seed en échec.");
    process.exitCode = 1;
  });
}
