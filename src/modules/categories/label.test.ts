// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CategoriesError } from "./errors";
import { cleanCategoryName, resolveCategoryLabel } from "./label";

const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (e) {
    return e instanceof CategoriesError ? e.code : "autre erreur";
  }
};

describe("cleanCategoryName", () => {
  it("retire les bords, réduit les espaces et normalise en NFC", () => {
    expect(cleanCategoryName("  Mes   envies \t")).toBe("Mes envies");
    expect(cleanCategoryName("Café")).toBe("Café");
  });

  it("accepte 40 caractères, refuse le 41e (label_too_long)", () => {
    expect(cleanCategoryName("a".repeat(40))).toBe("a".repeat(40));
    expect(codeOf(() => cleanCategoryName("a".repeat(41)))).toBe(
      "label_too_long",
    );
  });

  it("compte les caractères, pas les unités UTF-16", () => {
    expect(cleanCategoryName("🎁".repeat(40))).toBe("🎁".repeat(40));
  });

  it.each([
    ["vide", ""],
    ["espaces seuls", "   "],
    ["caractère de contrôle", "a\u0007b"],
    ["NUL", "a\u0000b"],
    ["espace de largeur nulle", "a\u200Bb"],
    ["inversion bidirectionnelle", "a\u202Eb"],
    ["isolat", "a\u2066b"],
    ["ZWJ hors emoji", "a\u200Db"],
    ["aucun caractère visible", "\u00AD"],
    ["pas une chaîne", 42],
    ["null", null],
  ])("refuse : %s (invalid_params)", (_cas, value) => {
    expect(codeOf(() => cleanCategoryName(value))).toBe("invalid_params");
  });

  it("garde un emoji composé (ZWJ entre pictogrammes) et retire U+00AD", () => {
    expect(cleanCategoryName("Famille 👨\u200D👩\u200D👧")).toBe(
      "Famille 👨\u200D👩\u200D👧",
    );
    expect(cleanCategoryName("Ca\u00ADdeaux")).toBe("Cadeaux");
  });
});

describe("resolveCategoryLabel", () => {
  const t = (path: string) => `traduit(${path})`;

  it("une catégorie de base non renommée suit la langue (traduction de la clé)", () => {
    const label = resolveCategoryLabel(
      { kind: "wishlist", key: "tech", name: null },
      t,
    );

    expect(label).toBe("traduit(base.wishlist.tech)");
  });

  it("une catégorie de base renommée est figée (le nom, jamais la traduction)", () => {
    const label = resolveCategoryLabel(
      { kind: "wishlist", key: "tech", name: "Gadgets" },
      t,
    );

    expect(label).toBe("Gadgets");
  });

  it("une catégorie d'Antoine (sans clé) montre son nom", () => {
    expect(
      resolveCategoryLabel({ kind: "bucket", key: null, name: "Zen" }, t),
    ).toBe("Zen");
  });

  it("la clé change de traduction selon la langue du traducteur", () => {
    const category = { kind: "bucket", key: "other", name: null };
    const fr = (p: string) => (p === "base.bucket.other" ? "Autre" : "?");
    const en = (p: string) => (p === "base.bucket.other" ? "Other" : "?");

    expect(resolveCategoryLabel(category, fr)).toBe("Autre");
    expect(resolveCategoryLabel(category, en)).toBe("Other");
  });
});
