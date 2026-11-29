// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserTx } from "@/db/client";

import en from "../../../messages/en.json";
import fr from "../../../messages/fr.json";

const m = vi.hoisted(() => ({
  listBucketItems: vi.fn(),
  addItem: vi.fn(),
  updateItem: vi.fn(),
  setItemDone: vi.fn(),
  removeItem: vi.fn(),
}));

vi.mock("./queries", () => ({ listBucketItems: m.listBucketItems }));
vi.mock("./mutations", () => ({
  addItem: m.addItem,
  updateItem: m.updateItem,
  setItemDone: m.setItemDone,
  removeItem: m.removeItem,
}));

import {
  invokeAction,
  prepareAction,
  registry,
  toToolDefinitions,
} from "../actions/registry";
import { bucketActions } from "./actions";

const WORKSPACE = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const OTHER_WORKSPACE = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const USER = "dc42fa70-09a7-4038-a3bb-f61dda854910";
const ITEM = "3a1f5c2e-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
const CATEGORY = "c1c1c1c1-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
const tx = {} as UserTx;
const CTX = {
  workspaceId: WORKSPACE,
  userId: USER,
  origin: "app" as const,
  tx,
};

const VALID: Record<string, Record<string, unknown>> = {
  "bucket.listItems": {},
  "bucket.addItem": {
    title: "Voir les aurores boréales",
    categoryId: CATEGORY,
    dueOn: "2028-11-29",
  },
  "bucket.updateItem": { itemId: ITEM, dueOn: null },
  "bucket.markDone": { itemId: ITEM, done: true },
  "bucket.removeItem": { itemId: ITEM },
  "bucket.listCategories": {},
  "bucket.saveCategory": { name: "Voyages" },
  "bucket.removeCategory": { categoryId: CATEGORY },
};
const NAMES = Object.keys(VALID);
const ASSISTANT = [
  "bucket.listItems",
  "bucket.addItem",
  "bucket.listCategories",
];
const READS = ["bucket.listItems", "bucket.listCategories"];

const prepare = (name: string, params: unknown) => () =>
  prepareAction(registry, name, params, "web");
const nothingCalled = () =>
  Object.values(m).flatMap((fn) => fn.mock.calls).length === 0;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("actions bucket.* : déclaration", () => {
  it("déclare les huit actions de la spec, rangées au registre", () => {
    expect(bucketActions.map((a) => a.name).sort()).toEqual([...NAMES].sort());
    for (const action of bucketActions) {
      expect(registry.get(action.name), action.name).toBe(action);
    }
  });

  it("deux lectures, six écritures ; markDone est une écriture", () => {
    for (const action of bucketActions) {
      expect(action.access, action.name).toBe(
        READS.includes(action.name) ? "read" : "write",
      );
    }
  });

  it("le canal assistant : les lectures et addItem seulement ; web pour toutes", () => {
    const names = bucketActions
      .filter((a) => a.channels.includes("assistant"))
      .map((a) => a.name)
      .sort();

    expect(names).toEqual([...ASSISTANT].sort());
    for (const action of bucketActions) {
      expect(action.channels, action.name).toContain("web");
    }
    for (const name of NAMES.filter((n) => !ASSISTANT.includes(n))) {
      expect(() =>
        prepareAction(registry, name, VALID[name], "assistant"),
      ).toThrow(expect.objectContaining({ code: "unknown_action" }));
    }
  });

  it("descriptions françaises et anglaises présentes, distinctes", () => {
    const english = en.actions.bucket as Record<string, string>;
    const french = fr.actions.bucket as Record<string, string>;

    for (const action of bucketActions) {
      const key = action.name.slice("bucket.".length);
      expect(action.description).toBe(`actions.bucket.${key}`);
      expect(english[key]?.trim(), `${key} (en)`).toBeTruthy();
      expect(french[key]?.trim(), `${key} (fr)`).toBeTruthy();
      expect(french[key]).not.toBe(english[key]);
    }
  });
});

describe("actions bucket.* : paramètres hors schéma", () => {
  it("accepte les paramètres valides, refuse toute clé en trop", () => {
    for (const name of NAMES) {
      expect(prepare(name, VALID[name]), name).not.toThrow();
      for (const [extra, value] of [
        ["workspaceId", OTHER_WORKSPACE],
        ["userId", USER],
        ["origin", "assistant"],
        ["kind", "wishlist"],
        ["key", "other"],
        ["doneAt", "2026-01-01"],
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
      ["bucket.addItem", {}],
      ["bucket.addItem", { title: 42 }],
      ["bucket.addItem", { title: "x".repeat(401) }],
      ["bucket.addItem", { title: "x", categoryId: "pas-un-uuid" }],
      ["bucket.addItem", { title: "x", dueOn: 20281129 }],
      ["bucket.updateItem", { title: "x" }],
      ["bucket.markDone", { itemId: ITEM }],
      ["bucket.markDone", { itemId: ITEM, done: "oui" }],
      ["bucket.removeItem", {}],
    ];

    for (const [name, params] of attempts) {
      expect(
        prepare(name, params),
        `${name} ${JSON.stringify(params)}`,
      ).toThrow(expect.objectContaining({ code: "invalid_params" }));
    }
    expect(nothingCalled()).toBe(true);
  });

  it("chaque champ des schémas d'outil porte une description", () => {
    for (const tool of toToolDefinitions("web")) {
      if (!tool.name.startsWith("bucket.")) continue;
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

describe("actions bucket.* : contexte et module", () => {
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

  it("passe le workspaceId du contexte et la transaction, une fonction du module par action", async () => {
    for (const fn of Object.values(m)) fn.mockResolvedValue("ok");
    const run = (name: string) =>
      invokeAction(prepareAction(registry, name, VALID[name], "web"), CTX);

    await run("bucket.listItems");
    await run("bucket.addItem");
    await run("bucket.updateItem");
    await run("bucket.markDone");
    await run("bucket.removeItem");

    expect(m.listBucketItems.mock.calls).toEqual([[WORKSPACE, tx]]);
    expect(m.addItem.mock.calls).toEqual([
      [WORKSPACE, VALID["bucket.addItem"], tx],
    ]);
    expect(m.updateItem.mock.calls).toEqual([
      [WORKSPACE, ITEM, { dueOn: null }, tx],
    ]);
    expect(m.setItemDone.mock.calls).toEqual([[WORKSPACE, ITEM, true, tx]]);
    expect(m.removeItem.mock.calls).toEqual([[WORKSPACE, ITEM, tx]]);
  });
});
