/**
 * Unique point d'entrée du classement d'un souhait dans une catégorie de base (spec BRAIN-106, « Catégorie »).
 * Ordre : catégorie lue sur la page (dernier segment d'un chemin « A > B > C », puis chemin entier)
 * > mots-clés du titre, puis de la marque seule (expression la plus longue d'abord) > « other ».
 * Fonction pure : la clé est traduite en catégorie du workspace par l'appelant. Modèle : `classifyAisle`.
 */
import type { BASE_CATEGORY_KEYS } from "@/modules/categories/base";

import { CATEGORY_DICTIONARY } from "./category-dictionary";

export type WishlistCategoryKey = (typeof BASE_CATEGORY_KEYS.wishlist)[number];
export type WishlistCategorySource = "category" | "keywords" | "fallback";
export type WishlistCategoryClassification = {
  key: WishlistCategoryKey;
  source: WishlistCategorySource;
};

const MAX_INPUT = 2000;
const MAX_PHRASE = 3;

const LOOKUP: ReadonlyMap<string, WishlistCategoryKey> = new Map(
  (
    Object.entries(CATEGORY_DICTIONARY) as [
      WishlistCategoryKey,
      readonly string[],
    ][]
  ).flatMap(([key, terms]) => terms.map((term) => [term, key] as const)),
);

/** Minuscules, sans accents, mots = suites de lettres et chiffres. */
function words(text: string): string[] {
  return (
    text
      .slice(0, MAX_INPUT)
      .toLowerCase()
      .replace(/œ/g, "oe")
      .replace(/æ/g, "ae")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/** Un mot tel quel, puis sans `s`, `x` ou `es` final (mots de plus de trois lettres). */
function variants(word: string): string[] {
  const out = [word];
  if (word.length > 3 && /[sx]$/.test(word)) out.push(word.slice(0, -1));
  if (word.length > 4 && word.endsWith("es")) out.push(word.slice(0, -2));
  return out;
}

function lookupPhrase(phrase: string[]): WishlistCategoryKey | undefined {
  let forms = [""];
  for (const w of phrase)
    forms = forms.flatMap((f) => variants(w).map((v) => (f ? `${f} ${v}` : v)));
  for (const form of forms) {
    const hit = LOOKUP.get(form);
    if (hit) return hit;
  }
  return undefined;
}

function lookupWords(list: string[]): WishlistCategoryKey | undefined {
  for (let size = Math.min(MAX_PHRASE, list.length); size >= 1; size--) {
    for (let start = 0; start + size <= list.length; start++) {
      const hit = lookupPhrase(list.slice(start, start + size));
      if (hit) return hit;
    }
  }
  return undefined;
}

function fromCategory(category: string): WishlistCategoryKey | undefined {
  const segments = category
    .slice(0, MAX_INPUT)
    .split(/[>/]/)
    .filter((s) => s.trim());
  const last = segments.at(-1);
  if (last) {
    const hit = lookupWords(words(last));
    if (hit) return hit;
  }
  return lookupWords(words(category));
}

export function classifyWishlistCategory({
  category,
  title,
  brand,
}: {
  category?: string | null;
  title?: string | null;
  brand?: string | null;
}): WishlistCategoryClassification {
  if (category) {
    const hit = fromCategory(category);
    if (hit) return { key: hit, source: "category" };
  }
  // Titre seul d'abord, puis marque seule : aucune expression à cheval entre les deux.
  const hit =
    lookupWords(words(title ?? "")) ?? lookupWords(words(brand ?? ""));
  if (hit) return { key: hit, source: "keywords" };
  return { key: "other", source: "fallback" };
}
