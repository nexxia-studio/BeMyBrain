import type { Context } from "@/modules/core/queries";

import type { TaskCategory } from "./queries";

// Assemblage pur de l'écran Réglages > Catégories (sans base : testable seul, importable par un composant).

export type CategorySpace = {
  id: string;
  name: string;
  /** Actives d'abord, dans l'ordre de `position` ; archivées ensuite. */
  categories: TaskCategory[];
};

/**
 * Un segment par espace Pro, par nom (français). Dans chacun, les catégories actives dans l'ordre de
 * `position`, puis les archivées (même ordre) : l'interrupteur « Archivées » les montre en bas.
 */
export function buildCategorySpaces(
  contexts: Pick<Context, "id" | "name" | "side">[],
  categories: TaskCategory[],
): CategorySpace[] {
  return contexts
    .filter((space) => space.side === "pro")
    .sort((a, b) => a.name.localeCompare(b.name, "fr"))
    .map((space) => {
      const own = categories
        .filter((category) => category.contextId === space.id)
        .sort((a, b) => a.position - b.position);
      return {
        id: space.id,
        name: space.name,
        categories: [
          ...own.filter((c) => !c.archived),
          ...own.filter((c) => c.archived),
        ],
      };
    });
}
