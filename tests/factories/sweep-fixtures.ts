import type { Pool } from "@neondatabase/serverless";

// Balayage des workspaces de fixture laissés par un lancement interrompu (insertCoreFixture crée
// `test-A-<run>` / `test-B-<run>`, run = 8 caractères hexadécimaux). Rôle propriétaire seulement.

/** Motif EXACT des noms de fixture (`newCoreFixture` : run = 8 premiers caractères d'un uuid). */
export const FIXTURE_NAME_PATTERN = /^test-[AB]-[0-9a-f]{8}$/;

/** Même motif côté SQL (regex POSIX de Postgres), ancré aux deux bouts. */
const FIXTURE_NAME_SQL = "^test-[AB]-[0-9a-f]{8}$";

/** Seuil par défaut : une heure, très au-delà de la durée d'un run (même la CI, plus lente). */
export const DEFAULT_OLDER_THAN_MS = 60 * 60 * 1000;

export function isFixtureName(name: string): boolean {
  return FIXTURE_NAME_PATTERN.test(name);
}

/** Vrai seulement si la création est strictement antérieure au seuil ; date invalide ou future : faux. */
export function isOlderThan(
  createdAt: Date,
  olderThanMs: number,
  now: Date = new Date(),
): boolean {
  const age = now.getTime() - createdAt.getTime();
  return Number.isFinite(age) && age > olderThanMs;
}

// Aucune FK en cascade (toutes `no action`) : enfants avant parents. `shopping_items` et
// `shopping_share_links` ont une FK composite vers `shopping_lists`, `tasks` vers `contexts`. `clients` et
// `task_categories` (0017) après `tasks` (FK de tasks, 0018) ; les marques d'un client partent avec lui dans
// la même requête (FK NO ACTION vérifiée en fin d'instruction).
export const DELETE_ORDER = [
  "shopping_share_links",
  "shopping_items",
  "shopping_aisle_order",
  "shopping_aisle_overrides",
  "shopping_lists",
  "wishlist_items",
  "bucket_items",
  "list_categories",
  "task_relations",
  "task_tags",
  "tasks",
  "clients",
  "task_categories",
  "tags",
  "contexts",
  "workspace_members",
] as const;

/**
 * Supprime les workspaces de fixture (nom conforme au motif ET créés avant `olderThanMs`) et leurs lignes.
 * Un workspace dont le nom diffère, même d'un caractère, n'est jamais touché. Rend le nombre supprimé.
 * Une transaction par workspace (un client, BEGIN…COMMIT, ROLLBACK en cas d'échec, erreur relancée) : un
 * abandon ne laisse jamais un workspace à moitié vidé. `signal.aborted` est lu entre deux workspaces
 * seulement (jamais au milieu d'une transaction).
 * `ownerPool` : pool propriétaire de la branche de test (createOwnerPool, erreurs étiquetées).
 */
export async function sweepOrphanFixtures(
  ownerPool: Pool,
  {
    olderThanMs = DEFAULT_OLDER_THAN_MS,
    signal,
  }: { olderThanMs?: number; signal?: { aborted: boolean } } = {},
): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMs);
  // Le SQL n'est qu'un pré-filtre ; le filtre réel est celui, testé, de isFixtureName et isOlderThan.
  const found = await ownerPool.query<{
    id: string;
    name: string;
    created_at: Date;
  }>(
    "select id, name, created_at from workspaces where name ~ $1 and created_at < $2",
    [FIXTURE_NAME_SQL, cutoff],
  );
  const ids = found.rows
    .filter(
      (row) =>
        isFixtureName(row.name) &&
        isOlderThan(new Date(row.created_at), olderThanMs),
    )
    .map((row) => row.id);
  if (ids.length === 0) return 0;
  let swept = 0;
  const client = await ownerPool.connect();
  try {
    for (const id of ids) {
      if (signal?.aborted) break;
      try {
        await client.query("BEGIN");
        // Une attente de verrou devient une erreur (55P03) au lieu d'un blocage silencieux.
        await client.query("SET LOCAL lock_timeout = '10s'");
        for (const table of DELETE_ORDER) {
          await client.query(
            `delete from ${table} where workspace_id = any($1)`,
            [[id]],
          );
        }
        // Nom revérifié à la suppression (même motif, côté SQL) : un workspace renommé entre-temps reste.
        const deleted = await client.query(
          "delete from workspaces where id = any($1) and name ~ $2",
          [[id], FIXTURE_NAME_SQL],
        );
        await client.query("COMMIT");
        swept += deleted.rowCount ?? 0;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    }
  } finally {
    client.release();
  }
  return swept;
}
