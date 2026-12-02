// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { UserTx } from "@/db/client";

import en from "../../../messages/en.json";
import fr from "../../../messages/fr.json";

const findClientByName = vi.hoisted(() => vi.fn());
const listClients = vi.hoisted(() => vi.fn());
const listRecentClients = vi.hoisted(() => vi.fn());
const findContextByLooseName = vi.hoisted(() => vi.fn());
const listAllContexts = vi.hoisted(() => vi.fn());
const createClient = vi.hoisted(() => vi.fn());
const renameClient = vi.hoisted(() => vi.fn());
const setClientParent = vi.hoisted(() => vi.fn());
const archiveClient = vi.hoisted(() => vi.fn());
const unarchiveClient = vi.hoisted(() => vi.fn());

vi.mock("./queries", () => ({
  findClientByName,
  listClients,
  listRecentClients,
}));
vi.mock("@/modules/core/queries", () => ({
  findContextByLooseName,
  listAllContexts,
}));
vi.mock("./mutations", () => ({
  createClient,
  renameClient,
  setClientParent,
  archiveClient,
  unarchiveClient,
}));

import {
  invokeAction,
  prepareAction,
  registry,
  toToolDefinitions,
} from "../actions/registry";
import { clientsActions } from "./actions";
import { CLIENTS_ERROR_MESSAGES, type ClientsErrorCode } from "./errors";

// Actions clients.* (tâche 10 de todo-pro) : canaux, résolution des noms, messages d'erreur. Sans base.

const WORKSPACE = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const USER = "dc42fa70-09a7-4038-a3bb-f61dda854910";
const NEXXIA = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
const HELO = "7c8d9e0f-1a2b-4c3d-9e4f-5a6b7c8d9e0f";
const GEMOLOGY = "8d9e0f1a-2b3c-4d4e-8f5a-6b7c8d9e0f1a";
const tx = {} as UserTx;
const CTX = {
  workspaceId: WORKSPACE,
  userId: USER,
  origin: "app" as const,
  tx,
};

const CLIENT_ACTIONS = [
  "clients.list",
  "clients.listRecent",
  "clients.create",
  "clients.update",
  "clients.archive",
  "clients.unarchive",
];
const CLIENT_WRITES = CLIENT_ACTIONS.filter(
  (n) => !n.startsWith("clients.list"),
);

const VALID: Record<string, Record<string, unknown>> = {
  "clients.list": { context: "Nexxia", includeArchived: true, query: "gemo" },
  "clients.listRecent": {},
  "clients.create": { name: "Gemology", context: "Nexxia" },
  "clients.update": { id: GEMOLOGY, name: "Gemology SA" },
  "clients.archive": { id: GEMOLOGY },
  "clients.unarchive": { id: GEMOLOGY },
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
  createClient.mockResolvedValue({ id: GEMOLOGY });
  renameClient.mockResolvedValue({ id: GEMOLOGY, name: "Gemology SA" });
  setClientParent.mockResolvedValue({ id: GEMOLOGY });
});

describe("clients.* : déclaration et canaux", () => {
  it("déclare les six actions du registre, lectures en read, écritures en write", () => {
    expect(clientsActions.map((a) => a.name)).toEqual(CLIENT_ACTIONS);
    for (const action of clientsActions) {
      expect(registry.get(action.name), action.name).toBe(action);
      expect(action.access, action.name).toBe(
        action.name.startsWith("clients.list") ? "read" : "write",
      );
    }
  });

  it("clients.list et clients.listRecent : web et assistant ; toute écriture : web seulement", () => {
    for (const name of ["clients.list", "clients.listRecent"]) {
      expect(registry.get(name)?.channels, name).toEqual(["web", "assistant"]);
    }
    for (const name of CLIENT_WRITES) {
      expect(registry.get(name)?.channels, name).toEqual(["web"]);
    }
  });

  it("aucune écriture clients.* ni de catégorie sur le canal assistant : unknown_action", () => {
    for (const name of [
      ...CLIENT_WRITES,
      "tasks.saveCategory",
      "tasks.moveCategory",
      "tasks.archiveCategory",
      "tasks.unarchiveCategory",
      "tasks.createStarterCategories",
    ]) {
      expect(
        () => prepareAction(registry, name, VALID[name] ?? {}, "assistant"),
        name,
      ).toThrow(expect.objectContaining({ code: "unknown_action" }));
    }
  });

  it("toToolDefinitions('assistant') contient les trois lectures, JSON Schema valide, un champ décrit, ni workspaceId, ni userId, ni origin", () => {
    const tools = toToolDefinitions("assistant").filter(
      (t) => t.name.startsWith("clients.") || t.name === "tasks.listCategories",
    );

    expect(tools.map((t) => t.name).sort()).toEqual([
      "clients.list",
      "clients.listRecent",
      "tasks.listCategories",
    ]);
    for (const tool of tools) {
      const reread = z.fromJSONSchema(tool.inputSchema);
      const properties = (tool.inputSchema.properties ?? {}) as Record<
        string,
        { description?: string }
      >;

      expect(reread.safeParse({}).success, tool.name).toBe(true);
      for (const reserved of ["workspaceId", "userId", "origin"]) {
        expect(properties, tool.name).not.toHaveProperty(reserved);
        expect(reread.safeParse({ [reserved]: "x" }).success, tool.name).toBe(
          false,
        );
      }
      for (const [key, property] of Object.entries(properties)) {
        expect(
          (property.description ?? "").trim(),
          `${tool.name}.${key}`,
        ).not.toBe("");
      }
    }
  });

  it("chaque schéma est strict, décrit champ par champ, sans workspaceId, userId ni origin (canal web compris)", () => {
    for (const name of CLIENT_ACTIONS) {
      const action = registry.get(name)!;
      const json = z.toJSONSchema(action.params, { io: "input" }) as {
        additionalProperties?: boolean;
        properties?: Record<string, { description?: string }>;
      };

      expect(action.params.safeParse(VALID[name]).success, name).toBe(true);
      expect(json.additionalProperties, name).toBe(false);
      for (const extra of ["workspaceId", "userId", "origin"]) {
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

  it("chaque description est traduite et dit comment l'utiliser et ce qu'elle renvoie", () => {
    const english = en.actions.clients as Record<string, string>;
    const french = fr.actions.clients as Record<string, string>;

    for (const name of CLIENT_ACTIONS) {
      const key = name.slice("clients.".length);
      expect(english[key], name).toMatch(/\bUse it\b/);
      expect(english[key], name).toMatch(/\bReturns\b/);
      expect(french[key]?.trim() ?? "", `${name} (fr)`).not.toBe("");
      expect(french[key], `${name} (fr)`).not.toBe(english[key]);
    }
  });
});

describe("clients.* : noms résolus dans l'action", () => {
  it("clients.list désigne l'espace par son nom et ajoute son nom à chaque client", async () => {
    listClients.mockResolvedValue([
      {
        id: GEMOLOGY,
        name: "Gemology",
        contextId: NEXXIA,
        parentId: HELO,
        parentName: "HElo",
        brandCount: 0,
        archived: false,
      },
    ]);

    const result = await run("clients.list", {
      context: "nexxia",
      query: "gemo",
    });

    expect(findContextByLooseName).toHaveBeenCalledWith(
      WORKSPACE,
      "nexxia",
      tx,
      "pro",
    );
    expect(listClients).toHaveBeenCalledWith(
      WORKSPACE,
      { contextId: NEXXIA, includeArchived: undefined, query: "gemo" },
      tx,
    );
    expect(result).toEqual([
      expect.objectContaining({
        id: GEMOLOGY,
        context: "Nexxia",
        parentName: "HElo",
      }),
    ]);
  });

  it("clients.list avec un espace inconnu → context_not_found, rien de lu", async () => {
    findContextByLooseName.mockResolvedValue(null);

    const attempt = run("clients.list", { context: "Inconnu" });

    await expect(attempt).rejects.toMatchObject({ code: "context_not_found" });
    expect(listClients).not.toHaveBeenCalled();
  });

  it("clients.create avec un parent par son nom : l'identifiant du parent est passé, jamais le nom", async () => {
    findClientByName.mockResolvedValue({
      id: HELO,
      name: "HElo Cosmetics",
      archived: false,
    });

    await run("clients.create", { name: "Gemology", parent: "helo cosmetics" });

    expect(findClientByName).toHaveBeenCalledWith(
      WORKSPACE,
      "helo cosmetics",
      tx,
    );
    expect(createClient).toHaveBeenCalledWith(
      WORKSPACE,
      { name: "Gemology", contextId: undefined, parentId: HELO },
      tx,
    );
  });

  it("clients.create avec un parent inconnu → client_not_found, rien d'écrit", async () => {
    findClientByName.mockResolvedValue(null);

    const attempt = run("clients.create", { name: "Gemology", parent: "Helo" });

    await expect(attempt).rejects.toMatchObject({ code: "client_not_found" });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("clients.create sans espace ni parent est refusé avant toute lecture (invalid_params)", () => {
    expect(() =>
      prepareAction(registry, "clients.create", { name: "Gemology" }, "web"),
    ).toThrow(expect.objectContaining({ code: "invalid_params" }));
  });

  it("clients.update range le parent avant le renommage (ordre des verrous), en une transaction", async () => {
    findClientByName.mockResolvedValue({
      id: HELO,
      name: "HElo",
      archived: false,
    });

    await run("clients.update", {
      id: GEMOLOGY,
      name: "Gemology SA",
      parent: "HElo",
    });

    expect(setClientParent).toHaveBeenCalledWith(
      WORKSPACE,
      { id: GEMOLOGY, parentId: HELO },
      tx,
    );
    expect(renameClient).toHaveBeenCalledWith(
      WORKSPACE,
      { id: GEMOLOGY, name: "Gemology SA" },
      tx,
    );
    expect(setClientParent.mock.invocationCallOrder[0]).toBeLessThan(
      renameClient.mock.invocationCallOrder[0]!,
    );
  });

  it("clients.update avec parent null détache sans chercher de client", async () => {
    await run("clients.update", { id: GEMOLOGY, parent: null });

    expect(findClientByName).not.toHaveBeenCalled();
    expect(setClientParent).toHaveBeenCalledWith(
      WORKSPACE,
      { id: GEMOLOGY, parentId: null },
      tx,
    );
    expect(renameClient).not.toHaveBeenCalled();
  });

  it("clients.update sans name ni parent est refusé (invalid_params)", () => {
    expect(() =>
      prepareAction(registry, "clients.update", { id: GEMOLOGY }, "web"),
    ).toThrow(expect.objectContaining({ code: "invalid_params" }));
  });

  it("clients.archive et clients.unarchive agissent sur le client du workspace de la session", async () => {
    await run("clients.archive", { id: GEMOLOGY });
    await run("clients.unarchive", { id: GEMOLOGY });

    expect(archiveClient).toHaveBeenCalledWith(WORKSPACE, GEMOLOGY, tx);
    expect(unarchiveClient).toHaveBeenCalledWith(WORKSPACE, GEMOLOGY, tx);
  });

  it("une erreur de nom introuvable ne porte que le code, jamais le nom reçu", async () => {
    findClientByName.mockResolvedValue(null);

    let caught: unknown;
    try {
      await run("clients.create", { name: "x", parent: "Zx9Repère" });
    } catch (error) {
      caught = error;
    }

    expect((caught as Error).message).toBe("client_not_found");
    expect(JSON.stringify(caught)).not.toContain("Zx9");
  });
});

describe("clients.* : messages d'erreur", () => {
  // Liste exhaustive vérifiée par le compilateur : un code ajouté au type sans entrée ici ne compile pas.
  const codes = Object.keys({
    invalid_params: true,
    name_too_long: true,
    client_not_found: true,
    client_name_taken: true,
    client_depth: true,
    client_context_mismatch: true,
    client_parent_archived: true,
    client_private_context: true,
    context_not_found: true,
    client_busy: true,
  } satisfies Record<ClientsErrorCode, true>);

  it("chaque code a un message anglais fixe, sans gabarit ni nom", () => {
    expect(Object.keys(CLIENTS_ERROR_MESSAGES).sort()).toEqual(
      [...codes].sort(),
    );
    for (const code of codes) {
      const message = CLIENTS_ERROR_MESSAGES[code as ClientsErrorCode];
      expect(message, code).toMatch(/^[A-Z][^{}]*\.$/);
    }
  });

  it("le message de client_name_taken invite à clients.unarchive avec l'id renvoyé", () => {
    expect(CLIENTS_ERROR_MESSAGES.client_name_taken).toMatch(
      /clients\.unarchive/,
    );
    expect(CLIENTS_ERROR_MESSAGES.client_name_taken).toMatch(/returned id/);
  });

  it("chaque code a une traduction d'interface en français et en anglais (clients.errors)", () => {
    expect(Object.keys(fr.clients.errors).sort()).toEqual([...codes].sort());
    expect(Object.keys(en.clients.errors).sort()).toEqual([...codes].sort());
    for (const code of codes) {
      const french = (fr.clients.errors as Record<string, string>)[code]!;
      const english = (en.clients.errors as Record<string, string>)[code]!;
      expect(french.trim(), `${code} (fr)`).not.toBe("");
      expect(english.trim(), `${code} (en)`).not.toBe("");
      expect(french, code).not.toBe(english);
    }
  });
});
