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
  if (typeof name !== "string") throw new CategoriesError("invalid_params");
  const clean = name
    .normalize("NFC")
    .replace(/\u00AD/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  const withoutZwj = clean.replace(
    /(?<=\p{Extended_Pictographic}[\u{FE0F}\u{1F3FB}-\u{1F3FF}]*)\u200D(?=\p{Extended_Pictographic})/gu,
    "",
  );
  if (/[\p{Cc}\p{Cf}]/u.test(withoutZwj)) {
    throw new CategoriesError("invalid_params");
  }
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(clean)) {
    throw new CategoriesError("invalid_params");
  }
  if ([...clean].length > CATEGORY_NAME_MAX) {
    throw new CategoriesError("label_too_long");
  }
  return clean;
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
