import { describe, expect, it } from "vitest";

import { cspSection } from "./csp-section";

describe("cspSection", () => {
  it.each([
    "/lists",
    "/lists/",
    "/lists/shopping",
    "/lists/shopping/",
    "/lists/wishlist/x",
    "/lists/bucket",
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
