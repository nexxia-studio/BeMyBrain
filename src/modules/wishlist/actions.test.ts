// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserTx } from "@/db/client";

import en from "../../../messages/en.json";
import fr from "../../../messages/fr.json";

const m = vi.hoisted(() => ({
  listWishlistItems: vi.fn(),
  getWishlistItemForUpdate: vi.fn(),
  addItem: vi.fn(),
  updateItem: vi.fn(),
  setItemPurchased: vi.fn(),
  removeItem: vi.fn(),
}));

vi.mock("./queries", () => ({
  listWishlistItems: m.listWishlistItems,
  getWishlistItemForUpdate: m.getWishlistItemForUpdate,
}));
vi.mock("./mutations", () => ({
  addItem: m.addItem,
  updateItem: m.updateItem,
  setItemPurchased: m.setItemPurchased,
  removeItem: m.removeItem,
}));

import { invokeAction, prepareAction, registry } from "../actions/registry";
import { wishlistActions } from "./actions";

const WORKSPACE = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const OTHER_WORKSPACE = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const USER = "dc42fa70-09a7-4038-a3bb-f61dda854910";
const ITEM = "3a1f5c2e-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
const CATEGORY = "c1c1c1c1-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
const LINK = "https://boutique.example/velo";
const tx = {} as UserTx;
const CTX = {
  workspaceId: WORKSPACE,
  userId: USER,
  origin: "app" as const,
  tx,
};

const VALID: Record<string, Record<string, unknown>> = {
  "wishlist.listItems": {},
  "wishlist.addItem": {
    title: "Vélo",
    url: LINK,
    price: "19,90",
    priority: "high",
    categoryId: CATEGORY,
  },
  "wishlist.updateItem": { itemId: ITEM, title: "Vélo gravel", price: null },
  "wishlist.markPurchased": { itemId: ITEM, purchased: true },
  "wishlist.removeItem": { itemId: ITEM },
  "wishlist.listCategories": {},
  "wishlist.saveCategory": { name: "Jardin" },
  "wishlist.removeCategory": { categoryId: CATEGORY },
};
const NAMES = Object.keys(VALID);
const ASSISTANT = [
  "wishlist.listItems",
  "wishlist.addItem",
  "wishlist.listCategories",
];
const READS = ["wishlist.listItems", "wishlist.listCategories"];

const prepare = (name: string, params: unknown) => () =>
  prepareAction(registry, name, params, "web");
const nothingCalled = () =>
  Object.values(m).flatMap((fn) => fn.mock.calls).length === 0;
const wish = (over: Record<string, unknown> = {}) => ({
  id: ITEM,
  title: "Vélo",
  url: LINK,
  imageUrl: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("actions wishlist.* : déclaration", () => {
  it("déclare les huit actions de la spec, rangées au registre", () => {
    expect(wishlistActions.map((a) => a.name).sort()).toEqual(
      [...NAMES].sort(),
    );
    for (const action of wishlistActions) {
      expect(registry.get(action.name), action.name).toBe(action);
    }
  });

  it("deux lectures, six écritures", () => {
    for (const action of wishlistActions) {
      expect(action.access, action.name).toBe(
        READS.includes(action.name) ? "read" : "write",
      );
    }
  });

  it("le canal assistant : les lectures et addItem seulement ; web pour toutes", () => {
    const names = wishlistActions
      .filter((a) => a.channels.includes("assistant"))
      .map((a) => a.name)
      .sort();

    expect(names).toEqual([...ASSISTANT].sort());
    for (const action of wishlistActions) {
      expect(action.channels, action.name).toContain("web");
    }
    for (const name of NAMES.filter((n) => !ASSISTANT.includes(n))) {
      expect(() =>
        prepareAction(registry, name, VALID[name], "assistant"),
      ).toThrow(expect.objectContaining({ code: "unknown_action" }));
    }
  });

  it("previewLink n'est pas au registre (appel réseau sortant)", () => {
    expect([...registry.keys()].filter((n) => /preview/i.test(n))).toEqual([]);
    expect(() =>
      prepareAction(registry, "wishlist.previewLink", { url: LINK }, "web"),
    ).toThrow(expect.objectContaining({ code: "unknown_action" }));
  });

  it("descriptions françaises et anglaises présentes, distinctes", () => {
    const english = en.actions.wishlist as Record<string, string>;
    const french = fr.actions.wishlist as Record<string, string>;

    for (const action of wishlistActions) {
      const key = action.name.slice("wishlist.".length);
      expect(action.description).toBe(`actions.wishlist.${key}`);
      expect(english[key]?.trim(), `${key} (en)`).toBeTruthy();
      expect(french[key]?.trim(), `${key} (fr)`).toBeTruthy();
      expect(french[key]).not.toBe(english[key]);
    }
  });
});

describe("actions wishlist.* : paramètres hors schéma", () => {
  it("accepte les paramètres valides, refuse toute clé en trop", () => {
    for (const name of NAMES) {
      expect(prepare(name, VALID[name]), name).not.toThrow();
      for (const [extra, value] of [
        ["workspaceId", OTHER_WORKSPACE],
        ["userId", USER],
        ["origin", "assistant"],
        ["kind", "bucket"],
        ["key", "other"],
        ["imageUrl", "https://cdn.example/a.png"],
        ["purchasedAt", "2026-01-01"],
        ["priceCents", 1],
      ]) {
        expect(
          prepare(name, { ...VALID[name], [extra]: value }),
          `${name} + ${extra}`,
        ).toThrow(expect.objectContaining({ code: "invalid_params" }));
      }
    }
    expect(nothingCalled()).toBe(true);
  });

  it("refuse des valeurs hors schéma sans rien appeler", () => {
    const attempts: [string, unknown][] = [
      ["wishlist.addItem", {}],
      ["wishlist.addItem", { title: 42 }],
      ["wishlist.addItem", { title: "x".repeat(401) }],
      ["wishlist.addItem", { title: "x", priority: "urgent" }],
      ["wishlist.addItem", { title: "x", categoryId: "pas-un-uuid" }],
      ["wishlist.addItem", { title: "x", price: 19.9 }],
      ["wishlist.updateItem", { title: "x" }],
      ["wishlist.updateItem", { itemId: "pas-un-uuid", title: "x" }],
      ["wishlist.markPurchased", { itemId: ITEM }],
      ["wishlist.markPurchased", { itemId: ITEM, purchased: "oui" }],
      ["wishlist.removeItem", {}],
      ["wishlist.saveCategory", {}],
      ["wishlist.removeCategory", { categoryId: 1 }],
    ];

    for (const [name, params] of attempts) {
      expect(
        prepare(name, params),
        `${name} ${JSON.stringify(params)}`,
      ).toThrow(expect.objectContaining({ code: "invalid_params" }));
    }
    expect(nothingCalled()).toBe(true);
  });

  it("brand est accepté à l'ajout et à la modification, null compris, et refuse un non-texte", () => {
    for (const name of ["wishlist.addItem", "wishlist.updateItem"]) {
      for (const brand of ["Nike", null]) {
        expect(
          prepare(name, { ...VALID[name], brand }),
          `${name} ${brand}`,
        ).not.toThrow();
      }
      expect(prepare(name, { ...VALID[name], brand: 5 }), name).toThrow(
        expect.objectContaining({ code: "invalid_params" }),
      );
    }
  });

  it("brand porte une description dans les outils addItem et updateItem", async () => {
    const { toToolDefinitions } = await import("../actions/registry");
    for (const tool of toToolDefinitions("web")) {
      if (!["wishlist.addItem", "wishlist.updateItem"].includes(tool.name))
        continue;
      const props = (tool.inputSchema.properties ?? {}) as Record<
        string,
        { description?: string }
      >;
      expect((props.brand?.description ?? "").trim(), tool.name).not.toBe("");
    }
  });

  it("chaque champ des schémas d'outil porte une description", async () => {
    const { toToolDefinitions } = await import("../actions/registry");
    for (const tool of toToolDefinitions("web")) {
      if (!tool.name.startsWith("wishlist.")) continue;
      const props = (tool.inputSchema.properties ?? {}) as Record<
        string,
        { description?: string }
      >;
      for (const [key, p] of Object.entries(props)) {
        expect((p.description ?? "").trim(), `${tool.name}.${key}`).not.toBe(
          "",
        );
      }
    }
  });
});

describe("actions wishlist.* : contexte et module", () => {
  it("refuse un contexte incomplet sans appeler le module", async () => {
    const broken = [
      { ...CTX, workspaceId: "" },
      { ...CTX, workspaceId: "pas-un-uuid" },
      { ...CTX, userId: "" },
      { ...CTX, tx: undefined as unknown as UserTx },
      { ...CTX, origin: undefined as unknown as "app" },
    ];

    for (const name of NAMES) {
      const prepared = prepareAction(registry, name, VALID[name], "web");
      for (const ctx of broken) {
        await expect(invokeAction(prepared, ctx), name).rejects.toMatchObject({
          code: "missing_context",
        });
      }
    }
    expect(nothingCalled()).toBe(true);
  });

  it("passe le workspaceId du contexte et la transaction au module", async () => {
    for (const fn of Object.values(m)) fn.mockResolvedValue(wish());
    const run = (name: string) =>
      invokeAction(prepareAction(registry, name, VALID[name], "web"), CTX);

    await run("wishlist.listItems");
    await run("wishlist.addItem");
    await run("wishlist.markPurchased");
    await run("wishlist.removeItem");

    expect(m.listWishlistItems.mock.calls[0]).toEqual([WORKSPACE, tx]);
    expect(m.addItem.mock.calls[0]).toEqual([
      WORKSPACE,
      VALID["wishlist.addItem"],
      tx,
    ]);
    expect(m.setItemPurchased.mock.calls[0]).toEqual([
      WORKSPACE,
      ITEM,
      true,
      tx,
    ]);
    expect(m.removeItem.mock.calls[0]).toEqual([WORKSPACE, ITEM, tx]);
  });
});

describe("wishlist.updateItem : le lien a-t-il changé ?", () => {
  const update = (params: Record<string, unknown>) =>
    invokeAction(
      prepareAction(registry, "wishlist.updateItem", params, "web"),
      CTX,
    ) as Promise<{ item: unknown; linkChanged: boolean; link: string | null }>;

  it("nouveau lien : linkChanged vrai et lien canonique rendu", async () => {
    const next = "https://boutique.example/vtt";
    m.getWishlistItemForUpdate.mockResolvedValue(wish());
    m.updateItem.mockResolvedValue(wish({ url: next }));

    const out = await update({ itemId: ITEM, url: next });

    expect(out).toMatchObject({ linkChanged: true, link: next });
    expect(m.getWishlistItemForUpdate.mock.calls[0]).toEqual([
      WORKSPACE,
      ITEM,
      tx,
    ]);
    expect(m.updateItem.mock.calls[0]).toEqual([
      WORKSPACE,
      ITEM,
      { url: next },
      tx,
    ]);
  });

  it("même lien, ou lien retiré : linkChanged faux, aucun lien rendu", async () => {
    m.getWishlistItemForUpdate.mockResolvedValue(wish());
    m.updateItem.mockResolvedValue(wish({ title: "Autre" }));
    expect(await update({ itemId: ITEM, title: "Autre" })).toMatchObject({
      linkChanged: false,
      link: null,
    });

    m.updateItem.mockResolvedValue(wish({ url: null }));
    expect(await update({ itemId: ITEM, url: null })).toMatchObject({
      linkChanged: false,
      link: null,
    });
  });

  it("le résultat n'offre aucun champ imageUrl à part de l'élément", async () => {
    m.getWishlistItemForUpdate.mockResolvedValue(wish());
    m.updateItem.mockResolvedValue(wish());

    const out = await update({ itemId: ITEM, title: "x" });

    expect(Object.keys(out).sort()).toEqual(["item", "link", "linkChanged"]);
  });
});
