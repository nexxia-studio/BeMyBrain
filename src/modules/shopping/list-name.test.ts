import { describe, expect, it } from "vitest";

import { DEFAULT_LIST_NAME, displayListName } from "./list-name";

describe("displayListName", () => {
  it("affiche le nom traduit quand le nom vaut exactement la valeur par défaut", () => {
    expect(displayListName(DEFAULT_LIST_NAME, "Groceries")).toBe("Groceries");
  });

  it("ne traduit jamais un nom saisi, même proche de la valeur par défaut", () => {
    for (const typed of ["Courses du samedi", "courses", "Courses ", "Bio"])
      expect(displayListName(typed, "Groceries")).toBe(typed);
  });
});
