import { cleanText } from "@/modules/core/clean-text";

import { CategoriesError } from "./errors";

// Logique pure des libellés de catégorie : sans base, testable seule.

export const CATEGORY_NAME_MAX = 40;

/**
 * Nom saisi : NFC, espaces réduits, bords retirés, U+00AD retiré. Refus (invalid_params) : caractère de
 * contrôle (\p{Cc}), caractère de format invisible (\p{Cf}) sauf U+200D entre deux pictogrammes, nom sans
 * aucun caractère visible. Plus de 40 caractères (NFC, comme char_length côté base) → label_too_long.
 * Même règle que cleanLabel du module shopping.
 */
export function cleanCategoryName(name: unknown): string {
  return cleanText(name, {
    max: CATEGORY_NAME_MAX,
    invalid: () => new CategoriesError("invalid_params"),
    tooLong: () => new CategoriesError("label_too_long"),
  });
}

export type CategoryLabelSource = {
  kind: string;
  key: string | null;
  name: string | null;
};

/**
 * Libellé affiché : le nom s'il y en a un (catégorie d'Antoine ou catégorie de base renommée, figée dans la
 * langue de la saisie), sinon la traduction de la clé (suit la langue). `t` est le traducteur de l'espace
 * `categories` (next-intl) ; chaîne vide si ni nom ni clé (la base l'interdit).
 */
export function resolveCategoryLabel(
  category: CategoryLabelSource,
  t: (path: string) => string,
): string {
  if (category.name !== null) return category.name;
  if (category.key !== null) return t(`base.${category.kind}.${category.key}`);
  return "";
}
