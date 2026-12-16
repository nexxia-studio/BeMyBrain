import { describe, expect, it } from "vitest";

import { BASE_CATEGORY_KEYS } from "@/modules/categories/base";

import { CATEGORY_DICTIONARY } from "./category-dictionary";
import { CATEGORY_REFERENCE_SET } from "./category-reference-set";
import { classifyWishlistCategory } from "./classify";

const normalize = (s: string) =>
  (
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).join(" ");
const keys = Object.keys(
  CATEGORY_DICTIONARY,
) as (keyof typeof CATEGORY_DICTIONARY)[];
const entries = keys.flatMap((key) =>
  CATEGORY_DICTIONARY[key].map((term) => ({ key, term })),
);

describe("dictionnaire des catégories de souhaits", () => {
  it("ne porte que des clés de base de la Wishlist, hors « other »", () => {
    const expected = BASE_CATEGORY_KEYS.wishlist.filter((k) => k !== "other");
    expect([...keys].sort()).toEqual([...expected].sort());
  });

  it("toutes les entrées sont normalisées, de 1 à 3 mots", () => {
    for (const { term } of entries) {
      expect(normalize(term), term).toBe(term);
      expect(term.split(" ").length, term).toBeLessThanOrEqual(3);
    }
  });

  it("aucune entrée n'est en double, ni dans une clé ni entre deux clés", () => {
    const seen = new Map<string, string>();
    const doubles: string[] = [];
    for (const { key, term } of entries) {
      const before = seen.get(term);
      if (before) doubles.push(`${term}: ${before} / ${key}`);
      seen.set(term, key);
    }
    expect(doubles).toEqual([]);
  });

  it("chaque clé compte au moins 30 entrées", () => {
    for (const key of keys)
      expect(CATEGORY_DICTIONARY[key].length, key).toBeGreaterThanOrEqual(30);
  });
});

describe("jeu de référence", () => {
  it("compte au moins 60 libellés, FR et EN, chaque clé couverte", () => {
    expect(CATEGORY_REFERENCE_SET.length).toBeGreaterThanOrEqual(60);
    expect(
      CATEGORY_REFERENCE_SET.filter((r) => r.lang === "fr").length,
    ).toBeGreaterThanOrEqual(25);
    expect(
      CATEGORY_REFERENCE_SET.filter((r) => r.lang === "en").length,
    ).toBeGreaterThanOrEqual(25);
    for (const key of BASE_CATEGORY_KEYS.wishlist)
      expect(
        CATEGORY_REFERENCE_SET.filter((r) => r.expected === key).length,
        key,
      ).toBeGreaterThanOrEqual(2);
  });

  it("le classement range au moins 90 % du jeu comme attendu", () => {
    const wrong = CATEGORY_REFERENCE_SET.filter(
      (r) => classifyWishlistCategory(r).key !== r.expected,
    ).map(
      (r) => `${r.title} (${r.expected} -> ${classifyWishlistCategory(r).key})`,
    );
    expect(
      wrong.length / CATEGORY_REFERENCE_SET.length,
      wrong.join(", "),
    ).toBeLessThanOrEqual(0.1);
  });
});
