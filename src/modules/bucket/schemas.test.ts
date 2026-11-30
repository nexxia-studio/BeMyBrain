import { describe, expect, it } from "vitest";

import {
  cleanTitle,
  parseAddInput,
  parseDueOn,
  parseUpdateInput,
  TITLE_MAX,
} from "./schemas";

const CATEGORY = "0b9c1a4e-6f6e-4c52-9a52-0a1b2c3d4e5f";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code ?? "autre";
  }
  return "ok";
}

describe("cleanTitle", () => {
  it("garde 120 caractères et refuse le 121e", () => {
    expect(cleanTitle("a".repeat(TITLE_MAX))).toHaveLength(120);
    expect(codeOf(() => cleanTitle("a".repeat(121)))).toBe("title_too_long");
  });

  it("compte en caractères NFC, pas en unités UTF-16", () => {
    expect(() => cleanTitle("é".repeat(120))).not.toThrow();
    expect(() => cleanTitle("e\u0301".repeat(120))).not.toThrow();
    expect(() => cleanTitle("😀".repeat(120))).not.toThrow();
  });

  it("réduit les espaces et retire les bords", () => {
    expect(cleanTitle("  Voir   les\taurores  ")).toBe("Voir les aurores");
  });

  it("refuse vide, espaces seuls, non-chaîne", () => {
    for (const bad of ["", "   ", 12, null, undefined, {}]) {
      expect(codeOf(() => cleanTitle(bad))).toBe("invalid_params");
    }
  });

  it("refuse les caractères de contrôle et la catégorie Cf", () => {
    for (const bad of [
      "a\u0000b",
      "a\u0007b",
      "a\u200Bb",
      "a\u202Eb",
      "a\u2066b",
    ]) {
      expect(codeOf(() => cleanTitle(bad))).toBe("invalid_params");
    }
  });

  it("retire U+00AD et accepte un emoji composé", () => {
    expect(cleanTitle("a\u00ADb")).toBe("ab");
    expect(() => cleanTitle("👨\u200D👩\u200D👧 Famille")).not.toThrow();
  });

  it("refuse un titre sans caractère visible", () => {
    expect(codeOf(() => cleanTitle("\u0301"))).toBe("invalid_params");
  });
});

describe("parseDueOn", () => {
  it("accepte un jour ISO, passé ou futur", () => {
    expect(parseDueOn("2019-03-04")).toBe("2019-03-04");
    expect(parseDueOn("2099-12-31")).toBe("2099-12-31");
    expect(parseDueOn("2024-02-29")).toBe("2024-02-29");
  });

  it("refuse tout ce qui n'est pas strictement AAAA-MM-JJ", () => {
    const bad = [
      "2024-2-9",
      "2024/02/09",
      "09-02-2024",
      "2024-02-09T00:00:00Z",
      "2024-02-09 ",
      " 2024-02-09",
      "20240209",
      "2024-02-30",
      "2023-02-29",
      "2024-13-01",
      "2024-00-10",
      "0000-01-01",
      "２０２４-02-09",
      "",
      20240209,
      new Date(),
    ];
    for (const b of bad)
      expect(codeOf(() => parseDueOn(b))).toBe("invalid_params");
  });
});

describe("parseAddInput", () => {
  it("titre seul : catégorie et date absentes", () => {
    expect(parseAddInput({ title: " Aurores " })).toEqual({
      title: "Aurores",
    });
  });

  it("titre, catégorie et date", () => {
    expect(
      parseAddInput({ title: "X", categoryId: CATEGORY, dueOn: "2030-01-02" }),
    ).toEqual({ title: "X", categoryId: CATEGORY, dueOn: "2030-01-02" });
  });

  it("refuse les champs inconnus, workspaceId, kind et doneAt compris", () => {
    for (const extra of ["workspaceId", "kind", "doneAt", "id", "userId"]) {
      expect(
        codeOf(() => parseAddInput({ title: "X", [extra]: CATEGORY })),
      ).toBe("invalid_params");
    }
  });

  it("refuse une catégorie qui n'est pas un uuid et une entrée qui n'est pas un objet", () => {
    expect(
      codeOf(() => parseAddInput({ title: "X", categoryId: "nope" })),
    ).toBe("invalid_params");
    expect(codeOf(() => parseAddInput(null))).toBe("invalid_params");
    expect(codeOf(() => parseAddInput([]))).toBe("invalid_params");
  });

  it("dueOn null à l'ajout équivaut à aucune date", () => {
    expect(parseAddInput({ title: "X", dueOn: null })).toEqual({ title: "X" });
  });
});

describe("parseUpdateInput", () => {
  it("modifie un champ ; dueOn null efface la date", () => {
    expect(parseUpdateInput({ dueOn: null })).toEqual({ dueOn: null });
    expect(parseUpdateInput({ title: " Y " })).toEqual({ title: "Y" });
    expect(parseUpdateInput({ categoryId: CATEGORY })).toEqual({
      categoryId: CATEGORY,
    });
  });

  it("refuse une modification vide et les champs inconnus", () => {
    expect(codeOf(() => parseUpdateInput({}))).toBe("invalid_params");
    expect(codeOf(() => parseUpdateInput({ kind: "bucket" }))).toBe(
      "invalid_params",
    );
    expect(codeOf(() => parseUpdateInput({ doneAt: "2024-01-01" }))).toBe(
      "invalid_params",
    );
    expect(
      codeOf(() => parseUpdateInput({ title: "X", workspaceId: CATEGORY })),
    ).toBe("invalid_params");
  });

  it("refuse une catégorie null (NOT NULL)", () => {
    expect(codeOf(() => parseUpdateInput({ categoryId: null }))).toBe(
      "invalid_params",
    );
  });
});
