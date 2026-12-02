import { sql } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { taskCategories } from "@/db/schema/clients";
import { nameKey } from "@/modules/core/name-key";

import { lockCategoryOrder } from "./categories";
import { TaskError } from "./errors";
import {
  countTaskCategories,
  getCategoryContext,
  parseCategoryWorkspace,
  type TaskCategory,
} from "./queries";
import { categoryIdSchema, parseTaskInput } from "./schemas";

// Catégories de départ des espaces pro (spec todo-pro, « Catégories de départ »). Chargé par le seed via tsx :
// ni `server-only` ni `next/*` ici, ni dans ce que ce fichier importe (verrou : starter-categories.imports.test.ts).
// Contenu d'Antoine, non traduit (ADR-007) ; choisi par `nameKey` du nom d'espace.

export const STARTER_CATEGORIES: Readonly<Record<string, readonly string[]>> = {
  nexxia: ["SEO", "Modifs site", "Développement", "Support", "Admin"],
  trustup: ["Modifs post-prod", "Process et automatisation", "Ticketing"],
};

/**
 * Crée la liste de départ d'un espace pro, dans l'ordre, et rend les catégories créées. Ne fait rien (rend `[]`)
 * si l'espace a déjà une catégorie, archivée comprise : ni doublon, ni retour d'une catégorie renommée ou
 * archivée. `category_private_context` (Privé), `context_not_found`, `no_starter_categories` (espace pro autre
 * que Nexxia et Trustup). `tx` : transaction de withUserDb, ou celle du seed.
 */
export async function createStarterCategories(
  workspaceId: string,
  contextId: string,
  tx: UserTx,
): Promise<TaskCategory[]> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const context = parseTaskInput(categoryIdSchema, contextId);

  const space = await getCategoryContext(workspace, context, tx);
  if (!space) throw new TaskError("context_not_found");
  if (space.kind !== "pro") throw new TaskError("category_private_context");
  const key = nameKey(space.name.trim());
  // Object.hasOwn : un espace nommé « constructor » ne doit pas remonter au prototype.
  const names = Object.hasOwn(STARTER_CATEGORIES, key)
    ? STARTER_CATEGORIES[key]
    : undefined;
  if (!names) throw new TaskError("no_starter_categories");

  // Sérialise deux appels simultanés : le second voit les catégories du premier.
  await lockCategoryOrder(workspace, context, tx);
  if ((await countTaskCategories(workspace, context, tx)) > 0) return [];

  // INSERT écrit en SQL : app_backend n'a le droit INSERT que sur (workspace_id, context_id, name, position).
  const result = await tx.execute<{ id: string; position: number }>(sql`
    insert into ${taskCategories} (workspace_id, context_id, name, position)
    values ${sql.join(
      names.map(
        (name, position) =>
          sql`(${workspace}::uuid, ${context}::uuid, ${name}::text, ${position}::integer)`,
      ),
      sql`, `,
    )}
    returning id, position`);
  const idByPosition = new Map(
    result.rows.map((r) => [Number(r.position), r.id]),
  );
  return names.map((name, position) => ({
    id: idByPosition.get(position)!,
    contextId: context,
    name,
    position,
    archived: false,
  }));
}
