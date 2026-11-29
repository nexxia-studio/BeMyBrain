// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserTx } from "@/db/client";

import en from "../../../messages/en.json";
import fr from "../../../messages/fr.json";

const m = vi.hoisted(() => ({
  listCategoriesOf: vi.fn(),
  saveCategory: vi.fn(),
  removeCategory: vi.fn(),
}));

vi.mock("./queries", () => ({ listCategoriesOf: m.listCategoriesOf }));
vi.mock("./mutations", () => ({
  saveCategory: m.saveCategory,
  removeCategory: m.removeCategory,
}));

import { invokeAction, prepareAction, registry } from "../actions/registry";
import { bucketCategoryActions, wishlistCategoryActions } from "./actions";

const WORKSPACE = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const USER = "dc42fa70-09a7-4038-a3bb-f61dda854910";
const CATEGORY = "3a1f5c2e-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
const tx = {} as UserTx;
const CTX = {
  workspaceId: WORKSPACE,
  userId: USER,
  origin: "app" as const,
  tx,
};

const KINDS = ["wishlist", "bucket"] as const;

const nothingCalled = () =>
  Object.values(m).flatMap((fn) => fn.mock.calls).length === 0;

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of Object.values(m)) fn.mockResolvedValue("ok");
});

describe.each(KINDS)("actions de catégories (%s)", (kind) => {
  const actions =
    kind === "wishlist" ? wishlistCategoryActions : bucketCategoryActions;
  const get = (verb: string) =>
    actions.find((a) => a.name === `${kind}.${verb}`)!;

  it("déclare listCategories (lecture), saveCategory et removeCategory (écriture), au registre", () => {
    expect(actions.map((a) => [a.name, a.access])).toEqual([
      [`${kind}.listCategories`, "read"],
      [`${kind}.saveCategory`, "write"],
      [`${kind}.removeCategory`, "write"],
    ]);
    for (const a of actions) expect(registry.get(a.name)).toBe(a);
  });

  it("canaux : web pour toutes, assistant pour la lecture seulement", () => {
    expect(get("listCategories").channels).toEqual(["web", "assistant"]);
    expect(get("saveCategory").channels).toEqual(["web"]);
    expect(get("removeCategory").channels).toEqual(["web"]);
  });

  it("descriptions françaises et anglaises présentes", () => {
    for (const a of actions) {
      const [, group, verb] = a.description.split(".");
      expect(group).toBe(kind);
      expect(
        (en.actions as Record<string, Record<string, string>>)[group]![verb!],
      ).toBeTruthy();
      expect(
        (fr.actions as Record<string, Record<string, string>>)[group]![verb!],
      ).toBeTruthy();
    }
  });

  it("le kind est fixé par l'action : jamais accepté des paramètres", () => {
    const other = kind === "wishlist" ? "bucket" : "wishlist";
    const attempts: [string, unknown][] = [
      ["listCategories", { kind: other }],
      ["saveCategory", { name: "Jardin", kind: other }],
      ["removeCategory", { categoryId: CATEGORY, kind: other }],
      ["saveCategory", { name: "Jardin", key: "other" }],
      ["saveCategory", { name: "Jardin", workspaceId: WORKSPACE }],
    ];

    for (const [verb, params] of attempts) {
      expect(() =>
        prepareAction(registry, `${kind}.${verb}`, params, "web"),
      ).toThrow(expect.objectContaining({ code: "invalid_params" }));
    }
    expect(nothingCalled()).toBe(true);
  });

  it("transmet le workspace du contexte, le kind de l'action et la transaction", async () => {
    const run = (verb: string, params: unknown) =>
      invokeAction(
        prepareAction(registry, `${kind}.${verb}`, params, "web"),
        CTX,
      );

    await run("listCategories", {});
    await run("saveCategory", { name: "Jardin" });
    await run("saveCategory", { id: CATEGORY, name: null });
    await run("removeCategory", { categoryId: CATEGORY });

    expect(m.listCategoriesOf.mock.calls[0]).toEqual([WORKSPACE, kind, tx]);
    expect(m.saveCategory.mock.calls[0]).toEqual([
      WORKSPACE,
      { kind, name: "Jardin" },
      tx,
    ]);
    expect(m.saveCategory.mock.calls[1]).toEqual([
      WORKSPACE,
      { id: CATEGORY, kind, name: null },
      tx,
    ]);
    expect(m.removeCategory.mock.calls[0]).toEqual([
      WORKSPACE,
      kind,
      CATEGORY,
      tx,
    ]);
  });

  it("refuse un contexte incomplet sans appeler le module", async () => {
    const broken = [
      { ...CTX, workspaceId: "" },
      { ...CTX, userId: "" },
      { ...CTX, tx: undefined as unknown as UserTx },
    ];
    const valid: Record<string, unknown> = {
      listCategories: {},
      saveCategory: { name: "Jardin" },
      removeCategory: { categoryId: CATEGORY },
    };

    for (const [verb, params] of Object.entries(valid)) {
      const prepared = prepareAction(
        registry,
        `${kind}.${verb}`,
        params,
        "web",
      );
      for (const ctx of broken) {
        await expect(invokeAction(prepared, ctx)).rejects.toMatchObject({
          code: "missing_context",
        });
      }
    }
    expect(nothingCalled()).toBe(true);
  });
});
