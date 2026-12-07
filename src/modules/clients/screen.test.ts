import { describe, expect, it } from "vitest";

import type { ClientListItem } from "./queries";
import { buildClientSpaces } from "./screen";

const client = (
  id: string,
  name: string,
  contextId: string,
): ClientListItem => ({
  id,
  name,
  contextId,
  parentId: null,
  archived: false,
  parentName: null,
  brandCount: 0,
});

describe("buildClientSpaces", () => {
  it("garde les espaces Pro seulement, par ordre alphabétique", () => {
    const spaces = buildClientSpaces(
      [
        { id: "s1", name: "Trustup", side: "pro" },
        { id: "s2", name: "Perso", side: "private" },
        { id: "s3", name: "Nexxia", side: "pro" },
      ],
      [],
      new Map(),
    );

    expect(spaces.map((s) => s.name)).toEqual(["Nexxia", "Trustup"]);
  });

  it("range chaque client dans son espace avec son nombre de tâches ouvertes, 0 par défaut", () => {
    const spaces = buildClientSpaces(
      [
        { id: "s1", name: "Nexxia", side: "pro" },
        { id: "s2", name: "Trustup", side: "pro" },
      ],
      [client("c1", "Alpha", "s1"), client("c2", "Beta", "s2")],
      new Map([["c1", 3]]),
    );

    expect(spaces[0]!.clients.map((c) => [c.name, c.openTaskCount])).toEqual([
      ["Alpha", 3],
    ]);
    expect(spaces[1]!.clients.map((c) => [c.name, c.openTaskCount])).toEqual([
      ["Beta", 0],
    ]);
  });
});
