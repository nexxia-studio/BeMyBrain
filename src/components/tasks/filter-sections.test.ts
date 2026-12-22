import { describe, expect, it } from "vitest";

import { sectionsBySpace } from "./filter-sections";

const item = (id: string, contextId: string, context: string) => ({
  id,
  name: `n-${id}`,
  contextId,
  context,
});

describe("sectionsBySpace", () => {
  it("groupe par espace, dans l'ordre de première apparition, lignes dans l'ordre reçu", () => {
    const sections = sectionsBySpace([
      item("a", "x", "Nexxia"),
      item("b", "y", "Trustup"),
      item("c", "x", "Nexxia"),
    ]);

    expect(sections.map((s) => [s.key, s.heading])).toEqual([
      ["x", "Nexxia"],
      ["y", "Trustup"],
    ]);
    expect(sections[0]!.rows.map((r) => r.value)).toEqual(["a", "c"]);
    expect(sections[1]!.rows.map((r) => r.value)).toEqual(["b"]);
  });

  it("retrait selon `indent`, absent par défaut", () => {
    const items = [item("a", "x", "N"), item("b", "x", "N")];

    expect(sectionsBySpace(items)[0]!.rows.map((r) => r.indent)).toEqual([
      false,
      false,
    ]);
    expect(
      sectionsBySpace(items, { indent: (i) => i.id === "b" })[0]!.rows.map(
        (r) => r.indent,
      ),
    ).toEqual([false, true]);
  });

  it("aucun élément : aucune section", () => {
    expect(sectionsBySpace([])).toEqual([]);
  });
});
