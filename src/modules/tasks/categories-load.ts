// Défense en plus : accès base, jamais dans un bundle client.
import "server-only";

import { withUserDb } from "@/db/client";
import { listAllContexts } from "@/modules/core/queries";

import { buildCategorySpaces, type CategorySpace } from "./categories-screen";
import { listTaskCategories } from "./queries";

/**
 * Données de Réglages > Catégories : espaces Pro et catégories (archivées comprises : l'interrupteur
 * « Archivées » filtre côté écran), lus dans UNE transaction avec le jeton de la session (RLS active),
 * `workspaceId` filtré. Point d'entrée de la page (src/app n'accède pas à la base).
 */
export function loadCategoriesScreen(
  token: string,
  workspaceId: string,
): Promise<CategorySpace[]> {
  return withUserDb(token, async (tx) => {
    const [contexts, categories] = await Promise.all([
      listAllContexts(workspaceId, tx),
      listTaskCategories(workspaceId, { includeArchived: true }, tx),
    ]);
    return buildCategorySpaces(contexts, categories);
  });
}
