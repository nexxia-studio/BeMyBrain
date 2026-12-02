import type { Pool } from "@neondatabase/serverless";

import type { CoreFixture } from "./core";

// Clients et catégories des tests de la migration 0017, posés avec le rôle propriétaire (DATABASE_TEST_URL).
// Supprimés par deleteClientsFixture, à appeler AVANT deleteCoreFixture (FK vers contexts).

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
