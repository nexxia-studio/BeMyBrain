import type { FilterSection } from "./FilterMenu";

/** Sections d'un menu de filtre : une par espace (ordre de première apparition), lignes dans l'ordre reçu. */
export function sectionsBySpace<
  T extends { id: string; name: string; contextId: string; context: string },
>(
  items: T[],
  options: { indent?: (item: T) => boolean } = {},
): FilterSection[] {
  return [...new Set(items.map((item) => item.contextId))].map((contextId) => {
    const inSpace = items.filter((item) => item.contextId === contextId);
    return {
      key: contextId,
      heading: inSpace[0]?.context,
      rows: inSpace.map((item) => ({
        value: item.id,
        label: item.name,
        indent: options.indent?.(item) ?? false,
      })),
    };
  });
}
