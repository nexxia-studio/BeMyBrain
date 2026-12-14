import { nameKey } from "@/modules/core/name-key";

// Listes de départ des espaces pro, sans zod ni base : importable par le seed (tsx) ET par un composant client
// (qui décide d'afficher « Créer les catégories de départ »). Rien d'autre que `name-key` ici.
// Contenu d'Antoine, non traduit (ADR-007) ; choisi par `nameKey` du nom d'espace.

export const STARTER_CATEGORIES: Readonly<Record<string, readonly string[]>> = {
  nexxia: ["SEO", "Modifs site", "Développement", "Support", "Admin"],
  trustup: ["Modifs post-prod", "Process et automatisation", "Ticketing"],
};

/** Liste de départ d'un espace pro d'après son nom (casse et accents ignorés), `undefined` sinon. */
export function starterCategoriesFor(
  spaceName: string,
): readonly string[] | undefined {
  const key = nameKey(spaceName.trim());
  // Object.hasOwn : un espace nommé « constructor » ne doit pas remonter au prototype.
  return Object.hasOwn(STARTER_CATEGORIES, key)
    ? STARTER_CATEGORIES[key]
    : undefined;
}

export function hasStarterCategories(spaceName: string): boolean {
  return starterCategoriesFor(spaceName) !== undefined;
}
