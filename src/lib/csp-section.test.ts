import { describe, expect, it } from "vitest";

import {
  CSP_SECTION_HEADER,
  cspSection,
  documentSectionMismatch,
  parseCspSection,
} from "./csp-section";

describe("cspSection", () => {
  it.each([
    "/lists",
    "/lists/",
    "/lists/shopping",
    "/lists/shopping/",
    "/lists/wishlist/x",
    "/lists/bucket",
    // La casse des sous-segments n'est pas distinguée, voulu : ces chemins rendent la 404.
    "/lists/WISHLIST",
  ])("%s : section lists", (path) => {
    expect(cspSection(path)).toBe("lists");
  });

  it.each([
    "/listsx",
    "/lists-old",
    "/dashboard",
    "/login",
    "/",
    "/l",
    "/l/a/b",
    "/x/lists/wishlist",
    "//lists/wishlist",
    "/Lists/shopping",
    "",
    "lists/shopping",
  ])("%s : section default", (path) => {
    expect(cspSection(path)).toBe("default");
  });

  // Chemin brut du proxy : un chemin déguisé (encodé, point, double barre) n'élargit jamais la CSP.
  it.each([
    "/lists/wishlist%2f..%2fdashboard",
    "/lists/%2e%2e/dashboard",
    "/lists/../dashboard",
    "/lists/./x",
    "/lists//x",
    "/lists\\x",
  ])("%s : section default (chemin non canonique)", (path) => {
    expect(cspSection(path)).toBe("default");
  });
});

describe("parseCspSection", () => {
  it.each(["lists", "default"] as const)("%s : valeur reconnue", (value) => {
    expect(parseCspSection(value)).toBe(value);
  });

  it.each([null, undefined, "", "Lists", " lists", "lists,default", "autre"])(
    "%s : valeur absente ou inconnue",
    (value) => {
      expect(parseCspSection(value)).toBeUndefined();
    },
  );

  it("l'en-tête interne a un nom fixe", () => {
    expect(CSP_SECTION_HEADER).toBe("x-bmb-csp-section");
  });
});

describe("documentSectionMismatch", () => {
  it.each([
    ["lists", "/lists/shopping", false],
    ["default", "/dashboard", false],
    ["default", "/lists/shopping", true],
    ["lists", "/dashboard", true],
    ["default", "/lists/x.y", false],
    ["default", "/lists/%2e", false],
    [undefined, "/dashboard", true],
    [undefined, "/lists/shopping", true],
    ["", "/dashboard", true],
    ["Lists", "/lists/shopping", true],
    ["autre", "/dashboard", true],
  ])("document %s sur %s : écart %s", (documentSection, path, expected) => {
    expect(documentSectionMismatch(documentSection, path)).toBe(expected);
  });
});
