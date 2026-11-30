// @vitest-environment node
import { describe, expect, it } from "vitest";

import en from "../../../messages/en.json";
import fr from "../../../messages/fr.json";
import {
  BASE_CATEGORY_KEYS,
  CATEGORY_KINDS,
  isCategoryKind,
  OTHER_KEY,
} from "./base";

describe("jeux de catégories de base (Q5)", () => {
  it("la wishlist en a 10 et la bucket list 8", () => {
    expect(BASE_CATEGORY_KEYS.wishlist).toHaveLength(10);
    expect(BASE_CATEGORY_KEYS.bucket).toHaveLength(8);
  });

  it.each(CATEGORY_KINDS)(
    "%s : clés uniques, 40 caractères au plus, « other » en dernier",
    (kind) => {
      const keys: readonly string[] = BASE_CATEGORY_KEYS[kind];

      expect(new Set(keys).size).toBe(keys.length);
      expect(keys.every((k) => k.length >= 1 && k.length <= 40)).toBe(true);
      expect(keys.at(-1)).toBe(OTHER_KEY);
    },
  );

  it.each(CATEGORY_KINDS)(
    "%s : chaque clé a un libellé FR et EN non vide",
    (kind) => {
      for (const key of BASE_CATEGORY_KEYS[kind]) {
        const frLabel = (fr.categories.base[kind] as Record<string, string>)[
          key
        ];
        const enLabel = (en.categories.base[kind] as Record<string, string>)[
          key
        ];

        expect(frLabel?.trim()).toBeTruthy();
        expect(enLabel?.trim()).toBeTruthy();
      }
    },
  );

  it("les libellés FR de la spec sont ceux de Q5", () => {
    expect(Object.values(fr.categories.base.wishlist)).toEqual([
      "Tech",
      "Maison",
      "Cuisine",
      "Vêtements",
      "Beauté et santé",
      "Sport",
      "Loisirs et culture",
      "Voyage",
      "Cadeaux",
      "Autre",
    ]);
    expect(Object.values(fr.categories.base.bucket)).toEqual([
      "Voyages",
      "Aventure et sport",
      "Culture et découvertes",
      "Gastronomie",
      "Apprendre",
      "Famille et amis",
      "Projets perso",
      "Autre",
    ]);
  });

  it("isCategoryKind refuse tout sauf wishlist et bucket", () => {
    expect(isCategoryKind("wishlist")).toBe(true);
    expect(isCategoryKind("bucket")).toBe(true);
    expect(isCategoryKind("shopping")).toBe(false);
    expect(isCategoryKind(undefined)).toBe(false);
  });
});
