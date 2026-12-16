// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "..");
const ALLOWED = new Set(["modules/wishlist/classify.ts"]);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

const DICTIONARY_IMPORT =
  /from\s+["'][^"']*category-(?:dictionary|reference-set)["']/;
export const importsCategoryDictionary = (source: string) =>
  DICTIONARY_IMPORT.test(source);

describe("classifyWishlistCategory reste le seul lecteur du dictionnaire", () => {
  it("le détecteur repère un import du dictionnaire", () => {
    expect(
      importsCategoryDictionary('import { X } from "./category-dictionary";'),
    ).toBe(true);
    expect(
      importsCategoryDictionary(
        'import { classifyWishlistCategory } from "./classify";',
      ),
    ).toBe(false);
  });

  it("aucun autre fichier de src/ n'importe le dictionnaire (hors tests et jeu de référence)", () => {
    const importers = files(SRC)
      .map((f) => ({ f, rel: relative(SRC, f).split("\\").join("/") }))
      .filter(({ rel }) => !ALLOWED.has(rel) && !/\.test\.tsx?$/.test(rel))
      .filter(({ f }) => importsCategoryDictionary(readFileSync(f, "utf8")))
      .map(({ rel }) => rel);
    expect(importers).toEqual([]);
  });
});
