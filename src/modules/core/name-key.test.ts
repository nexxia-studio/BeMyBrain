import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compactKey, matchName, nameKey, rankMatches } from "./name-key";

// Clés obtenues en SQL sur la branche `test` (tâche 1, 2026-12-02) : la fonction JS doit donner les mêmes.
const FIXED_KEYS: [string, string][] = [
  ["Gemology", "gemology"],
  ["gémology", "gemology"],
  ["GÉMOLOGY", "gemology"],
  ["Éléonore", "eleonore"],
  ["Façade", "facade"],
  ["Ñandú", "nandu"],
  ["école", "ecole"],
  ["école", "ecole"],
  ["Straße", "straße"],
  ["Ægir", "ægir"],
  ["Œuvre", "œuvre"],
  ["ﬁne", "ﬁne"],
  ["Café ☕", "cafe ☕"],
  ["İstanbul", "istanbul"],
  ["  Modifs   site  ", "  modifs   site  "],
  ["HElo Cosmetics", "helo cosmetics"],
  ["Ouate", "ouate"],
  ["Ouate France", "ouate france"],
];

describe("nameKey", () => {
  it.each(FIXED_KEYS)("%j donne %j, comme la colonne SQL", (name, key) => {
    expect(nameKey(name)).toBe(key);
  });
});

describe("compactKey", () => {
  it("retire espaces et ponctuation", () => {
    expect(compactKey("  Modifs   site ")).toBe("modifssite");
    expect(compactKey("Ouate-France, SA.")).toBe("ouatefrancesa");
  });
});

describe("matchName", () => {
  it("Gémology, GEMO et gemology trouvent Gemology", () => {
    expect(matchName("Gémology", "Gemology")).toBe("exact");
    expect(matchName("GEMO", "Gemology")).toBe("prefix");
    expect(matchName("gemology", "Gemology")).toBe("exact");
  });
  it("helocosm et cosm trouvent HElo Cosmetics", () => {
    expect(matchName("helocosm", "HElo Cosmetics")).toBe("prefix");
    expect(matchName("cosm", "HElo Cosmetics")).toBe("prefix");
  });
  it("modifssite trouve Modifs site", () => {
    expect(matchName("modifssite", "Modifs site")).not.toBeNull();
  });
  it("Ouate est exacte et préfixe de Ouate France", () => {
    expect(matchName("Ouate", "Ouate")).toBe("exact");
    expect(matchName("Ouate", "Ouate France")).toBe("prefix");
  });
  it("ne trouve pas un milieu de mot ni une requête vide", () => {
    expect(matchName("mology", "Gemology")).toBeNull();
    expect(matchName("", "Gemology")).toBeNull();
  });
});

describe("rankMatches", () => {
  const items = [
    { id: "a", name: "Ouate France" },
    { id: "b", name: "Ouate" },
    { id: "c", name: "Ouate Belgique" },
    { id: "d", name: "Autre" },
    { id: "e", name: "Ouaté Zèbre" },
  ];
  it("exacte, puis récents, puis ordre alphabétique", () => {
    expect(rankMatches("ouate", items, ["e"]).map((i) => i.id)).toEqual(["b", "e", "c", "a"]);
  });
  it("sans recherche utile, rien", () => {
    expect(rankMatches("zzz", items, [])).toEqual([]);
  });
});

describe("module", () => {
  it("n'importe pas zod", () => {
    const source = readFileSync(join(process.cwd(), "src/modules/core/name-key.ts"), "utf8");
    expect(source).not.toMatch(/from\s+["']zod/);
    expect(source).not.toMatch(/from\s+["']react/);
  });
});
