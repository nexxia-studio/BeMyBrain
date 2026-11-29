// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CategoriesError, parseWorkspace } from "./errors";
import { parseSaveCategoryInput } from "./schemas";

const UUID = "4f4e287c-9b1a-4c3e-8d2f-0a1b2c3d4e5f";

const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (e) {
    return e instanceof CategoriesError ? e.code : "autre erreur";
  }
};

describe("parseSaveCategoryInput", () => {
  it("accepte une création (kind et nom)", () => {
    expect(
      parseSaveCategoryInput({ kind: "wishlist", name: " Jeux " }),
    ).toEqual({ kind: "wishlist", name: "Jeux" });
  });

  it("accepte un renommage et le retour au libellé traduit (name null)", () => {
    expect(
      parseSaveCategoryInput({ id: UUID, kind: "bucket", name: "Zen" }),
    ).toEqual({ id: UUID, kind: "bucket", name: "Zen" });
    expect(
      parseSaveCategoryInput({ id: UUID, kind: "bucket", name: null }),
    ).toEqual({ id: UUID, kind: "bucket", name: null });
  });

  it("refuse `key` : jamais acceptée depuis un paramètre", () => {
    expect(
      codeOf(() =>
        parseSaveCategoryInput({ kind: "wishlist", name: "X", key: "other" }),
      ),
    ).toBe("invalid_params");
  });

  it("refuse workspaceId et tout champ inconnu", () => {
    expect(
      codeOf(() =>
        parseSaveCategoryInput({
          kind: "wishlist",
          name: "X",
          workspaceId: UUID,
        }),
      ),
    ).toBe("invalid_params");
  });

  it("refuse une création sans nom, un kind inconnu, un id qui n'est pas un uuid", () => {
    expect(
      codeOf(() => parseSaveCategoryInput({ kind: "wishlist", name: null })),
    ).toBe("invalid_params");
    expect(
      codeOf(() => parseSaveCategoryInput({ kind: "shopping", name: "X" })),
    ).toBe("invalid_params");
    expect(
      codeOf(() =>
        parseSaveCategoryInput({ id: "abc", kind: "wishlist", name: "X" }),
      ),
    ).toBe("invalid_params");
  });

  it("refuse une entrée qui n'est pas un objet", () => {
    expect(codeOf(() => parseSaveCategoryInput(null))).toBe("invalid_params");
    expect(codeOf(() => parseSaveCategoryInput([]))).toBe("invalid_params");
    expect(codeOf(() => parseSaveCategoryInput("x"))).toBe("invalid_params");
  });
});

describe("parseWorkspace", () => {
  it("refuse ce qui n'est pas un uuid", () => {
    expect(codeOf(() => parseWorkspace("x"))).toBe("invalid_params");
    expect(codeOf(() => parseWorkspace(undefined))).toBe("invalid_params");
    expect(codeOf(() => parseWorkspace(UUID))).toBe("ok");
  });
});
