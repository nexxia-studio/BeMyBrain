// @vitest-environment node
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Non-régression (plan todo-pro, tâche 24) : créer un client depuis l'ajout rapide, puis résoudre le jeton
// `@` sur les listes relues. Chaîne réelle : appels de l'ajout rapide, Server Actions, garde de session,
// registre, `quick-syntax`. Sans base : jeton, appartenance et fonctions de module simulés (l'écriture en
// base est tenue par les tests du module clients).

const getSessionToken = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
const resolveMembership = vi.hoisted(() => vi.fn());
const runActionWithToken = vi.hoisted(() => vi.fn());
const createClient = vi.hoisted(() => vi.fn());
const listClients = vi.hoisted(() => vi.fn());
const listRecentClients = vi.hoisted(() => vi.fn());
const findClientByName = vi.hoisted(() => vi.fn());
const createTask = vi.hoisted(() => vi.fn());
const findContextByLooseName = vi.hoisted(() => vi.fn());
const listAllContexts = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/server", () => ({ getSessionToken }));
vi.mock("@/modules/core/membership", () => ({ resolveMembership }));
vi.mock("@/modules/actions/run", () => ({ runActionWithToken }));
vi.mock("@/modules/clients/mutations", () => ({ createClient }));
vi.mock("@/modules/clients/queries", () => ({
  listClients,
  listRecentClients,
  findClientByName,
}));
vi.mock("@/modules/tasks/mutations", () => ({ createTask }));
vi.mock("@/modules/core/queries", () => ({
  findContextByLooseName,
  listAllContexts,
}));
vi.mock("@/modules/shopping/write-signal", () => ({
  channelBeforeWrite: vi.fn(async () => null),
  signalAfterWrite: vi.fn(async () => {}),
}));
vi.mock("@/lib/defer-after-response", () => ({
  deferAfterResponse: vi.fn(async () => {}),
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      host: "bemybrain.test",
      "x-forwarded-proto": "https",
      "next-action": "408598b1af6ee1d3946827f5f62fd65e1f908928e8",
      referer: "https://bemybrain.test/tasks",
    }),
}));

import { runAppAction } from "@/app/(app)/tasks/actions";
import {
  invokeAction,
  prepareAction,
  registry,
} from "@/modules/actions/registry";
import { nameKey } from "@/modules/core/name-key";
import {
  parseQuickInput,
  resolveQuickInput,
} from "@/modules/tasks/quick-syntax";

import {
  createQuickAddClient,
  loadQuickAddClients,
} from "./load-quick-add-refs";

const WORKSPACE = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const USER = "dc42fa70-09a7-4038-a3bb-f61dda854910";
const NEXXIA = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
const LUMEN = "7c8d9e0f-1a2b-4c3d-9e4f-5a6b7c8d9e0f";
const TASK = "3a1f5c2e-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
const SPACE = { id: NEXXIA, name: "Nexxia" };

type Stored = {
  id: string;
  name: string;
  contextId: string;
  parentId: string | null;
  parentName: string | null;
  brandCount: number;
  archived: boolean;
};
let store: Stored[] = [];

/** Jeton `@` résolu sur les clients que l'ajout rapide relit par le registre. */
async function resolveTyped(text: string) {
  const loaded = await loadQuickAddClients();
  return resolveQuickInput(
    parseQuickInput(text),
    { clients: loaded!.clients, categories: [] },
    { contextId: null, recentIds: loaded!.recentIds },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  store = [];
  getSessionToken.mockResolvedValue("eyJ.jwt.signe");
  resolveMembership.mockResolvedValue({
    userId: USER,
    workspace: { id: WORKSPACE, name: "BeMyBrain" },
  });
  runActionWithToken.mockImplementation(
    async (_token, workspaceId, origin, name, params) => {
      const prepared = prepareAction(registry, name, params, "web");
      const result = await invokeAction(prepared, {
        workspaceId,
        userId: USER,
        origin,
        tx: {} as never,
      });
      return { name: prepared.name, access: prepared.access, result };
    },
  );
  findContextByLooseName.mockImplementation(async (_w, name: string) =>
    nameKey(name) === nameKey(SPACE.name) ? SPACE : null,
  );
  listAllContexts.mockResolvedValue([SPACE]);
  createClient.mockImplementation(async (_w, input) => {
    const client = {
      id: LUMEN,
      name: input.name,
      contextId: input.contextId,
      parentId: null,
      archived: false,
    };
    store.push({ ...client, parentName: null, brandCount: 0 });
    return client;
  });
  listClients.mockImplementation(async () => [...store]);
  listRecentClients.mockResolvedValue([]);
  findClientByName.mockImplementation(
    async (_w, name: string) =>
      store.find((c) => nameKey(c.name) === nameKey(name)) ?? null,
  );
  createTask.mockResolvedValue({ id: TASK });
});

describe("création depuis l'ajout rapide", () => {
  it("créer Lumen depuis l'ajout rapide → client créé dans Nexxia, jeton résolu", async () => {
    const before = await resolveTyped("Relancer @lumen");
    expect(before.client).toBeNull();
    expect(before.unresolved.map((t) => t.raw)).toEqual(["@lumen"]);

    const created = await createQuickAddClient("Lumen", SPACE);

    expect(createClient).toHaveBeenCalledWith(
      WORKSPACE,
      { name: "Lumen", contextId: NEXXIA },
      expect.anything(),
    );
    expect(created).toMatchObject({
      ok: true,
      option: { id: LUMEN, name: "Lumen", context: "Nexxia" },
    });

    const after = await resolveTyped("Relancer @lumen");
    expect(after.client).toMatchObject({ id: LUMEN, contextId: NEXXIA });
    expect(after.title).toBe("Relancer");
    expect(after.unresolved).toEqual([]);

    await runAppAction("tasks.create", {
      title: after.title,
      client: after.client!.name,
    });
    expect(createTask.mock.calls[0]![1]).toEqual({
      title: "Relancer",
      clientId: LUMEN,
    });
  });

  it("sans session → redirection vers /login, aucun client créé", async () => {
    getSessionToken.mockResolvedValue(null);

    const error = await createQuickAddClient("Lumen", SPACE).catch(
      (reason: unknown) => reason,
    );

    expect(isRedirectError(error)).toBe(true);
    expect((error as { digest: string }).digest).toContain(
      ";/login?next=%2Ftasks;",
    );
    expect(runActionWithToken).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
  });
});
