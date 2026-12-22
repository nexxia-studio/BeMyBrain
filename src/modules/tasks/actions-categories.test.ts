// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { UserTx } from "@/db/client";

import en from "../../../messages/en.json";
import fr from "../../../messages/fr.json";

const findContextByLooseName = vi.hoisted(() => vi.fn());
const listAllContexts = vi.hoisted(() => vi.fn());
const listTaskCategories = vi.hoisted(() => vi.fn());
const saveTaskCategory = vi.hoisted(() => vi.fn());
const moveTaskCategory = vi.hoisted(() => vi.fn());
const archiveTaskCategory = vi.hoisted(() => vi.fn());
const unarchiveTaskCategory = vi.hoisted(() => vi.fn());
const createStarterCategories = vi.hoisted(() => vi.fn());

vi.mock("@/modules/core/queries", () => ({
  findContextByLooseName,
  listAllContexts,
}));
vi.mock("./queries", () => ({ listTaskCategories }));
vi.mock("./categories", () => ({
  saveTaskCategory,
  moveTaskCategory,
  archiveTaskCategory,
  unarchiveTaskCategory,
}));
vi.mock("./starter-categories", () => ({ createStarterCategories }));

import { invokeAction, prepareAction, registry } from "../actions/registry";
import { taskCategoryActions } from "./actions";

// Actions de catégories de tâches (tâche 10 de todo-pro) : canaux, résolution de l'espace par son nom. Sans base.

const WORKSPACE = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const USER = "dc42fa70-09a7-4038-a3bb-f61dda854910";
const NEXXIA = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
const CATEGORY = "8d9e0f1a-2b3c-4d4e-8f5a-6b7c8d9e0f1a";
const tx = {} as UserTx;
const CTX = {
  workspaceId: WORKSPACE,
  userId: USER,
  origin: "app" as const,
  tx,
};

const NAMES = [
  "tasks.listCategories",
  "tasks.saveCategory",
  "tasks.moveCategory",
  "tasks.archiveCategory",
  "tasks.unarchiveCategory",
  "tasks.createStarterCategories",
];
const VALID: Record<string, Record<string, unknown>> = {
  "tasks.listCategories": { context: "Nexxia", includeArchived: true },
  "tasks.saveCategory": { context: "Nexxia", name: "SEO" },
  "tasks.moveCategory": { id: CATEGORY, direction: "down" },
  "tasks.archiveCategory": { id: CATEGORY },
  "tasks.unarchiveCategory": { id: CATEGORY },
  "tasks.createStarterCategories": { context: "Nexxia" },
};

function run(name: string, params: unknown) {
  return invokeAction(prepareAction(registry, name, params, "web"), CTX);
}

beforeEach(() => {
  vi.resetAllMocks();
  findContextByLooseName.mockResolvedValue({
    id: NEXXIA,
    name: "Nexxia",
    side: "pro",
  });
  listAllContexts.mockResolvedValue([
    { id: NEXXIA, name: "Nexxia", side: "pro" },
  ]);
  for (const fn of [
    saveTaskCategory,
    moveTaskCategory,
    archiveTaskCategory,
    unarchiveTaskCategory,
    createStarterCategories,
  ])
    fn.mockResolvedValue({ id: CATEGORY });
});

describe("actions de catégories : déclaration", () => {
  it("six actions, lecture en web et assistant, cinq écritures en web seulement", () => {
    expect(taskCategoryActions.map((a) => a.name)).toEqual(NAMES);
    for (const action of taskCategoryActions) {
      expect(registry.get(action.name), action.name).toBe(action);
    }
    expect(registry.get("tasks.listCategories")).toMatchObject({
      access: "read",
      channels: ["web", "assistant"],
    });
    for (const name of NAMES.slice(1)) {
      expect(registry.get(name), name).toMatchObject({
        access: "write",
        channels: ["web"],
      });
    }
  });

  it("chaque schéma est strict et chaque champ décrit, sans workspaceId, userId ni origin", () => {
    for (const name of NAMES) {
      const action = registry.get(name)!;
      const json = z.toJSONSchema(action.params, { io: "input" }) as {
        additionalProperties?: boolean;
        properties?: Record<string, { description?: string }>;
      };

      expect(action.params.safeParse(VALID[name]).success, name).toBe(true);
      expect(json.additionalProperties, name).toBe(false);
      for (const extra of ["workspaceId", "userId", "origin", "contextId"]) {
        expect(
          action.params.safeParse({ ...VALID[name], [extra]: "x" }).success,
          `${name} + ${extra}`,
        ).toBe(false);
      }
      for (const [key, property] of Object.entries(json.properties ?? {})) {
        expect((property.description ?? "").trim(), `${name}.${key}`).not.toBe(
          "",
        );
      }
    }
  });

  it("chaque description est traduite ; celle de l'assistant dit comment l'utiliser et ce qu'elle renvoie", () => {
    const english = en.actions.tasks as Record<string, string>;
    const french = fr.actions.tasks as Record<string, string>;

    for (const name of NAMES) {
      const key = name.slice("tasks.".length);
      expect(english[key], name).toMatch(/\bUse it\b/);
      expect(english[key], name).toMatch(/\bReturns\b/);
      expect(french[key]?.trim() ?? "", `${name} (fr)`).not.toBe("");
      expect(french[key], `${name} (fr)`).not.toBe(english[key]);
    }
  });
});

describe("actions de catégories : espace par son nom", () => {
  it("tasks.listCategories lit l'espace nommé et ajoute le nom de l'espace à chaque catégorie", async () => {
    listTaskCategories.mockResolvedValue([
      {
        id: CATEGORY,
        contextId: NEXXIA,
        name: "SEO",
        position: 0,
        archived: false,
      },
    ]);

    const result = await run("tasks.listCategories", { context: "nexxia" });

    expect(findContextByLooseName).toHaveBeenCalledWith(
      WORKSPACE,
      "nexxia",
      tx,
      "pro",
    );
    expect(listTaskCategories).toHaveBeenCalledWith(
      WORKSPACE,
      { contextId: NEXXIA, includeArchived: undefined },
      tx,
    );
    expect(result).toEqual([
      expect.objectContaining({ id: CATEGORY, context: "Nexxia" }),
    ]);
  });

  it("tasks.listCategories sans espace lit tous les espaces Pro", async () => {
    listTaskCategories.mockResolvedValue([]);

    await run("tasks.listCategories", {});

    expect(findContextByLooseName).not.toHaveBeenCalled();
    expect(listTaskCategories).toHaveBeenCalledWith(
      WORKSPACE,
      { contextId: undefined, includeArchived: undefined },
      tx,
    );
  });

  it("un espace inconnu → context_not_found, rien d'appelé", async () => {
    findContextByLooseName.mockResolvedValue(null);

    for (const name of [
      "tasks.listCategories",
      "tasks.saveCategory",
      "tasks.createStarterCategories",
    ]) {
      await expect(run(name, VALID[name]), name).rejects.toMatchObject({
        code: "context_not_found",
      });
    }
    expect(listTaskCategories).not.toHaveBeenCalled();
    expect(saveTaskCategory).not.toHaveBeenCalled();
    expect(createStarterCategories).not.toHaveBeenCalled();
  });

  it("tasks.saveCategory crée dans l'espace nommé, ou renomme par id", async () => {
    await run("tasks.saveCategory", { context: "Nexxia", name: "SEO" });
    await run("tasks.saveCategory", { id: CATEGORY, name: "Référencement" });

    expect(saveTaskCategory).toHaveBeenNthCalledWith(
      1,
      WORKSPACE,
      { contextId: NEXXIA, name: "SEO" },
      tx,
    );
    expect(saveTaskCategory).toHaveBeenNthCalledWith(
      2,
      WORKSPACE,
      { id: CATEGORY, name: "Référencement" },
      tx,
    );
  });

  it("tasks.saveCategory exige l'espace ou l'id, jamais les deux ni aucun (invalid_params)", () => {
    for (const params of [
      { name: "SEO" },
      { id: CATEGORY, context: "Nexxia", name: "SEO" },
    ]) {
      expect(() =>
        prepareAction(registry, "tasks.saveCategory", params, "web"),
      ).toThrow(expect.objectContaining({ code: "invalid_params" }));
    }
  });

  it("tasks.moveCategory, archiveCategory et unarchiveCategory agissent sur le workspace de la session", async () => {
    await run("tasks.moveCategory", { id: CATEGORY, direction: "up" });
    await run("tasks.archiveCategory", { id: CATEGORY });
    await run("tasks.unarchiveCategory", { id: CATEGORY });

    expect(moveTaskCategory).toHaveBeenCalledWith(
      WORKSPACE,
      { id: CATEGORY, direction: "up" },
      tx,
    );
    expect(archiveTaskCategory).toHaveBeenCalledWith(WORKSPACE, CATEGORY, tx);
    expect(unarchiveTaskCategory).toHaveBeenCalledWith(WORKSPACE, CATEGORY, tx);
  });

  it("tasks.createStarterCategories passe l'identifiant de l'espace nommé et rend les catégories créées", async () => {
    createStarterCategories.mockResolvedValue([]);

    const result = await run("tasks.createStarterCategories", {
      context: "Nexxia",
    });

    expect(createStarterCategories).toHaveBeenCalledWith(WORKSPACE, NEXXIA, tx);
    expect(result).toEqual([]);
  });
});
