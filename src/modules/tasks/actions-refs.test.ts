// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserTx } from "@/db/client";

const findClientByName = vi.hoisted(() => vi.fn());
const findContextByName = vi.hoisted(() => vi.fn());
const getTask = vi.hoisted(() => vi.fn());
const listTaskCategories = vi.hoisted(() => vi.fn());
const listTasks = vi.hoisted(() => vi.fn());
const listBoard = vi.hoisted(() => vi.fn());
const createTask = vi.hoisted(() => vi.fn());
const updateTask = vi.hoisted(() => vi.fn());

vi.mock("@/modules/clients/queries", () => ({ findClientByName }));
vi.mock("./queries", () => ({
  findContextByName,
  getTask,
  listTaskCategories,
  listTasks,
  listBoard,
}));
vi.mock("./mutations", () => ({ createTask, updateTask }));

import { invokeAction, prepareAction, registry } from "../actions/registry";

// Client et catégorie par NOM dans tasks.create, tasks.update, tasks.list et tasks.listBoard (spec todo-pro,
// « Registre d'actions ») : nom exact (casse, accents, forme compacte), jamais un préfixe ; un nom introuvable
// est une erreur. Sans base : les lectures et mutations du module sont simulées.

const WORKSPACE = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const USER = "dc42fa70-09a7-4038-a3bb-f61dda854910";
const TASK = "3a1f5c2e-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
const NEXXIA = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
const TRUSTUP = "6f7a8b9c-0d1e-4f2a-9b3c-4d5e6f7a8b9c";
const GEMOLOGY = "7c8d9e0f-1a2b-4c3d-9e4f-5a6b7c8d9e0f";
const SEO_NEXXIA = "8d9e0f1a-2b3c-4d4e-8f5a-6b7c8d9e0f1a";
const SEO_TRUSTUP = "9e0f1a2b-3c4d-4e5f-9a6b-7c8d9e0f1a2b";
const tx = {} as UserTx;
const CTX = {
  workspaceId: WORKSPACE,
  userId: USER,
  origin: "app" as const,
  tx,
};

const gemology = (archived = false) => ({
  id: GEMOLOGY,
  name: "Gemology",
  contextId: NEXXIA,
  parentId: null,
  parentName: null,
  brandCount: 0,
  archived,
});
const category = (id: string, contextId: string, archived = false) => ({
  id,
  contextId,
  name: "SEO",
  position: 0,
  archived,
});

function run(
  name: string,
  params: unknown,
  channel: "web" | "assistant" = "assistant",
) {
  return invokeAction(prepareAction(registry, name, params, channel), CTX);
}

beforeEach(() => {
  vi.resetAllMocks();
  createTask.mockResolvedValue({ id: TASK });
  updateTask.mockResolvedValue({ id: TASK });
  listTasks.mockResolvedValue({ tasks: [], truncated: false });
  listBoard.mockResolvedValue({ columns: [] });
});

describe("tasks.create : client et catégorie par nom", () => {
  it("client: gemology → côté Pro, l'identifiant du client est passé, jamais le nom", async () => {
    findClientByName.mockResolvedValue(gemology());

    await run("tasks.create", { title: "Relancer", client: "gemology" });

    expect(findClientByName).toHaveBeenCalledWith(WORKSPACE, "gemology", tx);
    const input = createTask.mock.calls[0]![1];
    expect(input).toEqual({ title: "Relancer", clientId: GEMOLOGY });
    expect(input).not.toHaveProperty("client");
  });

  it("client: gemo (préfixe) → client_not_found, rien d'écrit", async () => {
    findClientByName.mockResolvedValue(null);

    const attempt = run("tasks.create", { title: "Relancer", client: "gemo" });

    await expect(attempt).rejects.toMatchObject({ code: "client_not_found" });
    expect(createTask).not.toHaveBeenCalled();
  });

  it("un client archivé → client_archived, rien d'écrit", async () => {
    findClientByName.mockResolvedValue(gemology(true));

    const attempt = run("tasks.create", { title: "t", client: "Gemology" });

    await expect(attempt).rejects.toMatchObject({ code: "client_archived" });
    expect(createTask).not.toHaveBeenCalled();
  });

  it("category avec context : cherchée dans l'espace nommé, nom à la casse et aux accents près", async () => {
    findContextByName.mockResolvedValue({ id: NEXXIA, side: "pro" });
    listTaskCategories.mockResolvedValue([category(SEO_NEXXIA, NEXXIA)]);

    await run("tasks.create", {
      title: "t",
      context: "Nexxia",
      category: "séo",
    });

    expect(listTaskCategories).toHaveBeenCalledWith(
      WORKSPACE,
      { contextId: NEXXIA, includeArchived: true },
      tx,
    );
    expect(createTask.mock.calls[0]![1]).toMatchObject({
      categoryId: SEO_NEXXIA,
    });
  });

  it("category sans espace, sans client ni parente → context_required", async () => {
    const attempt = run("tasks.create", {
      title: "t",
      side: "pro",
      category: "SEO",
    });

    await expect(attempt).rejects.toMatchObject({ code: "context_required" });
    expect(createTask).not.toHaveBeenCalled();
  });

  it("client et category : la catégorie se cherche dans l'espace du client", async () => {
    findClientByName.mockResolvedValue(gemology());
    listTaskCategories.mockResolvedValue([category(SEO_NEXXIA, NEXXIA)]);

    await run("tasks.create", {
      title: "t",
      client: "Gemology",
      category: "SEO",
    });

    expect(findContextByName).not.toHaveBeenCalled();
    expect(listTaskCategories).toHaveBeenCalledWith(
      WORKSPACE,
      { contextId: NEXXIA, includeArchived: true },
      tx,
    );
    expect(createTask.mock.calls[0]![1]).toMatchObject({
      clientId: GEMOLOGY,
      categoryId: SEO_NEXXIA,
    });
  });

  it("une sous-tâche cherche la catégorie dans l'espace de sa parente", async () => {
    getTask.mockResolvedValue({ id: TASK, contextId: TRUSTUP });
    listTaskCategories.mockResolvedValue([category(SEO_TRUSTUP, TRUSTUP)]);

    await run("tasks.create", { title: "t", parentId: TASK, category: "SEO" });

    expect(listTaskCategories).toHaveBeenCalledWith(
      WORKSPACE,
      { contextId: TRUSTUP, includeArchived: true },
      tx,
    );
  });

  it("une catégorie archivée → category_archived", async () => {
    findContextByName.mockResolvedValue({ id: NEXXIA, side: "pro" });
    listTaskCategories.mockResolvedValue([category(SEO_NEXXIA, NEXXIA, true)]);

    const attempt = run("tasks.create", {
      title: "t",
      context: "Nexxia",
      category: "SEO",
    });

    await expect(attempt).rejects.toMatchObject({ code: "category_archived" });
  });

  it("clientId et categoryId (uuid) ne sont plus des paramètres", () => {
    for (const key of ["clientId", "categoryId"]) {
      expect(() =>
        prepareAction(
          registry,
          "tasks.create",
          { title: "t", side: "pro", [key]: GEMOLOGY },
          "assistant",
        ),
      ).toThrow(expect.objectContaining({ code: "invalid_params" }));
    }
  });
});

describe("tasks.update : client et catégorie par nom, null pour retirer", () => {
  it("null retire le client et la catégorie sans rien chercher", async () => {
    await run("tasks.update", { taskId: TASK, client: null, category: null });

    expect(findClientByName).not.toHaveBeenCalled();
    expect(listTaskCategories).not.toHaveBeenCalled();
    expect(updateTask).toHaveBeenCalledWith(
      WORKSPACE,
      { taskId: TASK, clientId: null, categoryId: null },
      tx,
    );
  });

  it("un client d'un autre espace, sans context : l'identifiant du client suit, l'espace est celui du client", async () => {
    findClientByName.mockResolvedValue(gemology());
    listTaskCategories.mockResolvedValue([category(SEO_NEXXIA, NEXXIA)]);

    await run("tasks.update", {
      taskId: TASK,
      client: "Gemology",
      category: "SEO",
    });

    expect(updateTask.mock.calls[0]![1]).toEqual({
      taskId: TASK,
      clientId: GEMOLOGY,
      categoryId: SEO_NEXXIA,
    });
    expect(getTask).not.toHaveBeenCalled();
  });

  it("une catégorie seule se cherche dans l'espace actuel de la tâche", async () => {
    getTask.mockResolvedValue({ id: TASK, contextId: TRUSTUP });
    listTaskCategories.mockResolvedValue([category(SEO_TRUSTUP, TRUSTUP)]);

    await run("tasks.update", { taskId: TASK, category: "SEO" });

    expect(getTask).toHaveBeenCalledWith(WORKSPACE, TASK, tx);
    expect(updateTask.mock.calls[0]![1]).toEqual({
      taskId: TASK,
      categoryId: SEO_TRUSTUP,
    });
  });

  it("une catégorie sur une tâche sans espace → context_required", async () => {
    getTask.mockResolvedValue({ id: TASK, contextId: null });

    const attempt = run("tasks.update", { taskId: TASK, category: "SEO" });

    await expect(attempt).rejects.toMatchObject({ code: "context_required" });
    expect(updateTask).not.toHaveBeenCalled();
  });

  it("une catégorie avec context: null (espace retiré) → context_required", async () => {
    const attempt = run("tasks.update", {
      taskId: TASK,
      context: null,
      category: "SEO",
    });

    await expect(attempt).rejects.toMatchObject({ code: "context_required" });
  });
});

describe("tasks.list et tasks.listBoard : filtres par nom", () => {
  it("client: none et category: none passent tels quels, sans recherche", async () => {
    await run("tasks.list", { client: "none", category: "none" });

    expect(findClientByName).not.toHaveBeenCalled();
    expect(listTasks.mock.calls[0]![1]).toMatchObject({
      clientId: "none",
      categoryId: "none",
    });
  });

  it('seule la valeur exacte "none" est « aucun » : « None » est un nom de client', async () => {
    findClientByName.mockResolvedValue(null);

    const attempt = run("tasks.list", { client: "None" });

    await expect(attempt).rejects.toMatchObject({ code: "client_not_found" });
    expect(findClientByName).toHaveBeenCalledWith(WORKSPACE, "None", tx);
  });

  it("un nom de client introuvable est une erreur, jamais un filtre ignoré", async () => {
    findClientByName.mockResolvedValue(null);

    const attempt = run("tasks.list", { client: "gemo" });

    await expect(attempt).rejects.toMatchObject({ code: "client_not_found" });
    expect(listTasks).not.toHaveBeenCalled();
  });

  it("un client archivé en filtre → client_archived", async () => {
    findClientByName.mockResolvedValue(gemology(true));

    const attempt = run("tasks.listBoard", { side: "pro", client: "Gemology" });

    await expect(attempt).rejects.toMatchObject({ code: "client_archived" });
    expect(listBoard).not.toHaveBeenCalled();
  });

  it("un client d'un autre espace que celui du filtre → client_context_mismatch", async () => {
    findClientByName.mockResolvedValue(gemology());
    findContextByName.mockResolvedValue({ id: TRUSTUP, side: "pro" });

    const attempt = run("tasks.list", {
      context: "Trustup",
      client: "Gemology",
    });

    await expect(attempt).rejects.toMatchObject({
      code: "client_context_mismatch",
    });
    expect(listTasks).not.toHaveBeenCalled();
  });

  it("le client, par son espace, borne la recherche de la catégorie", async () => {
    findClientByName.mockResolvedValue(gemology());
    listTaskCategories.mockResolvedValue([category(SEO_NEXXIA, NEXXIA)]);

    await run("tasks.list", { client: "Gemology", category: "SEO" });

    expect(listTaskCategories).toHaveBeenCalledWith(
      WORKSPACE,
      { contextId: NEXXIA, includeArchived: true },
      tx,
    );
    expect(listTasks.mock.calls[0]![1]).toMatchObject({
      clientId: GEMOLOGY,
      categoryId: SEO_NEXXIA,
    });
  });

  it("une catégorie présente dans deux espaces, sans espace → context_required", async () => {
    listTaskCategories.mockResolvedValue([
      category(SEO_NEXXIA, NEXXIA),
      category(SEO_TRUSTUP, TRUSTUP),
    ]);

    const attempt = run("tasks.list", { category: "SEO" });

    await expect(attempt).rejects.toMatchObject({ code: "context_required" });
    expect(listTasks).not.toHaveBeenCalled();
  });

  it("une catégorie inconnue → category_not_found", async () => {
    listTaskCategories.mockResolvedValue([category(SEO_NEXXIA, NEXXIA)]);

    const attempt = run("tasks.listBoard", { side: "pro", category: "SE" });

    await expect(attempt).rejects.toMatchObject({ code: "category_not_found" });
  });

  it("tasks.listBoard passe les identifiants résolus à la lecture", async () => {
    findClientByName.mockResolvedValue(gemology());

    await run("tasks.listBoard", { side: "pro", client: "Gemology" });

    expect(listBoard.mock.calls[0]![1]).toMatchObject({
      side: "pro",
      clientId: GEMOLOGY,
    });
    expect(listBoard.mock.calls[0]![1]).not.toHaveProperty("client");
  });
});

describe("aucun nom reçu dans une erreur", () => {
  it("l'erreur d'un nom introuvable ne porte que le code", async () => {
    findClientByName.mockResolvedValue(null);
    listTaskCategories.mockResolvedValue([]);

    for (const params of [{ client: "Zx9Repère" }, { category: "Zx9Repère" }]) {
      let caught: unknown;
      try {
        await run("tasks.list", params);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(JSON.stringify(caught)).not.toContain("Zx9");
      expect((caught as Error).message).not.toContain("Zx9");
      expect((caught as Error).message).toMatch(/^[a-z_]+$/);
    }
  });
});
