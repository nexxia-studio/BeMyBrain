import { describe, expect, it } from "vitest";

import { buildCategorySpaces } from "./categories-screen";
import type { TaskCategory } from "./queries";

const cat = (
  id: string,
  contextId: string,
  position: number,
  archived = false,
): TaskCategory => ({ id, contextId, name: id, position, archived });

describe("buildCategorySpaces", () => {
  it("garde les espaces Pro par nom, actives dans l'ordre puis archivées", () => {
    const spaces = buildCategorySpaces(
      [
        { id: "s1", name: "Trustup", side: "pro" },
        { id: "s2", name: "Perso", side: "private" },
        { id: "s3", name: "Nexxia", side: "pro" },
      ],
      [
        cat("b", "s3", 1),
        cat("old", "s3", 0, true),
        cat("a", "s3", 0),
        cat("t", "s1", 0),
        cat("p", "s2", 0),
      ],
    );

    expect(spaces.map((s) => s.name)).toEqual(["Nexxia", "Trustup"]);
    expect(spaces[0].categories.map((c) => c.id)).toEqual(["a", "b", "old"]);
    expect(spaces[1].categories.map((c) => c.id)).toEqual(["t"]);
  });
});
