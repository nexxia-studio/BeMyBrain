import { describe, expect, it } from "vitest";

import { hasStarterCategories, starterCategoriesFor } from "./starter-list";

describe("liste de départ d'un espace", () => {
  it("Nexxia et Trustup ont une liste, casse et accents ignorés", () => {
    expect(hasStarterCategories("Nexxia")).toBe(true);
    expect(hasStarterCategories(" TRUSTUP ")).toBe(true);
    expect(starterCategoriesFor("nexxia")).toHaveLength(5);
  });

  it("un autre espace n'en a pas, ni un nom du prototype", () => {
    expect(hasStarterCategories("Viniz")).toBe(false);
    expect(hasStarterCategories("constructor")).toBe(false);
  });
});
