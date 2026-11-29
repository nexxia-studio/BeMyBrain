// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { UserTx } from "@/db/client";

import { addItem, updateItem } from "./mutations";

// Traduction de 23503 (catégorie supprimée entre la vérification et l'écriture), sans base : tx factice.
vi.mock("@/modules/categories/mutations", () => ({
  ensureBaseCategories: vi.fn(async () => {}),
}));
vi.mock("@/modules/categories/queries", () => ({
  getCategory: vi.fn(async () => ({ id: "c" })),
  getOtherCategoryId: vi.fn(async () => "c"),
}));

const WS = "0b9c1a4e-6f6e-4c52-9a52-0a1b2c3d4e5f";
const ITEM = "1b9c1a4e-6f6e-4c52-9a52-0a1b2c3d4e5f";
const CATEGORY = "2b9c1a4e-6f6e-4c52-9a52-0a1b2c3d4e5f";

const pgError = (code: string) => Object.assign(new Error("pg"), { code });

function failingTx(code: string): UserTx {
  const fail = () => Promise.reject(pgError(code));
  return {
    execute: fail,
    update: () => ({ set: () => ({ where: () => ({ returning: fail }) }) }),
  } as unknown as UserTx;
}

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (e as { code?: string }).code ?? "autre",
  );

describe("23503 à l'écriture", () => {
  it("addItem : catégorie disparue → category_not_found", async () => {
    const code = await codeOf(
      addItem(WS, { title: "X", categoryId: CATEGORY }, failingTx("23503")),
    );

    expect(code).toBe("category_not_found");
  });

  it("updateItem : catégorie disparue → category_not_found", async () => {
    const code = await codeOf(
      updateItem(WS, ITEM, { categoryId: CATEGORY }, failingTx("23503")),
    );

    expect(code).toBe("category_not_found");
  });

  it("témoin : un autre code (23514) ressort tel quel", async () => {
    const add = await codeOf(
      addItem(WS, { title: "X", categoryId: CATEGORY }, failingTx("23514")),
    );
    const update = await codeOf(
      updateItem(WS, ITEM, { categoryId: CATEGORY }, failingTx("23514")),
    );

    expect(add).toBe("23514");
    expect(update).toBe("23514");
  });
});
