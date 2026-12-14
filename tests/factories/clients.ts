import type { Pool } from "@neondatabase/serverless";

import type { CoreFixture } from "./core";

// Clients et catégories des tests de la migration 0017, posés avec le rôle propriétaire (DATABASE_TEST_URL).
// Supprimés par deleteClientsFixture, que deleteCoreFixture appelle seul (après les tâches, avant les contextes).

/** Supprime clients (marques comprises : une seule requête pour la FK parente) et catégories des deux workspaces. */
export async function deleteClientsFixture(
  owner: Pool,
  core: CoreFixture,
): Promise<void> {
  const ids = [core.workspaceA, core.workspaceB];
  await owner.query("delete from clients where workspace_id = any($1)", [ids]);
  await owner.query(
    "delete from task_categories where workspace_id = any($1)",
    [ids],
  );
}

/** Espace pro de plus dans un workspace de la fixture (supprimé par deleteCoreFixture). Rend son id. */
export async function insertProContext(
  owner: Pool,
  workspaceId: string,
  name: string,
): Promise<string> {
  const result = await owner.query<{ id: string }>(
    "insert into contexts (workspace_id, name, kind, position) values ($1, $2, 'pro', 1) returning id",
    [workspaceId, name],
  );
  return result.rows[0].id;
}

/**
 * Tâche liée à un client, posée par le propriétaire (côté pro, `createdBy` explicite). `createdAt` et `trashed`
 * règlent l'ordre et la corbeille. À supprimer par deleteTasksOfFixture AVANT deleteClientsFixture (FK tasks_client_fk).
 */
export async function insertClientTask(
  owner: Pool,
  opts: {
    workspaceId: string;
    userId: string;
    contextId: string;
    clientId: string;
    createdAt: Date;
    trashed?: boolean;
  },
): Promise<string> {
  const result = await owner.query<{ id: string }>(
    `insert into tasks (workspace_id, side, context_id, client_id, title, origin, created_by, created_at, deleted_at)
     values ($1, 'pro', $2, $3, 'Tâche de test', 'app', $4, $5, $6) returning id`,
    [
      opts.workspaceId,
      opts.contextId,
      opts.clientId,
      opts.userId,
      opts.createdAt,
      opts.trashed ? new Date() : null,
    ],
  );
  return result.rows[0].id;
}

/** Supprime les tâches des deux workspaces de la fixture (avant deleteClientsFixture). */
export async function deleteTasksOfFixture(
  owner: Pool,
  core: CoreFixture,
): Promise<void> {
  await owner.query("delete from tasks where workspace_id = any($1)", [
    [core.workspaceA, core.workspaceB],
  ]);
}
