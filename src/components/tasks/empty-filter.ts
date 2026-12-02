/** État vide d'une liste ou d'un tableau filtré par client ou catégorie (texte déjà traduit par la page). */
export type EmptyFilter = {
  /** « Rien pour Gemology » : le nom saisi n'est jamais traduit. */
  text: string;
  /** « Voir tous les clients » : retire ce seul filtre. */
  linkLabel: string;
  href: string;
};

export const EMPTY_FILTER_LINK_CLASSES =
  "flex min-h-11 items-center text-small font-semibold text-link no-underline hover:text-link-hover";
