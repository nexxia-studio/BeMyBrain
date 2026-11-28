// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserTx } from "@/db/client";

import en from "../../../messages/en.json";
import fr from "../../../messages/fr.json";

const m = vi.hoisted(() => ({
  getShoppingList: vi.fn(),
  getShareStatus: vi.fn(),
  revealShareLink: vi.fn(),
  createShareLink: vi.fn(),
  regenerateShareLink: vi.fn(),
  revokeShareLink: vi.fn(),
}));

vi.mock("./queries", () => ({
  getShoppingList: m.getShoppingList,
  getShareStatus: m.getShareStatus,
  revealShareLink: m.revealShareLink,
}));
vi.mock("./share", () => ({
  createShareLink: m.createShareLink,
  regenerateShareLink: m.regenerateShareLink,
  revokeShareLink: m.revokeShareLink,
}));
vi.mock("./mutations", () => ({}));

import {
  invokeAction,
  prepareAction,
  registry,
  toToolDefinitions,
} from "../actions/registry";
import { shoppingShareActions } from "./actions";

const WORKSPACE = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const OTHER_WORKSPACE = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const USER = "dc42fa70-09a7-4038-a3bb-f61dda854910";
const LINK = "3a1f5c2e-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
const tx = {} as UserTx;
const CTX = {
  workspaceId: WORKSPACE,
  userId: USER,
  origin: "app" as const,
  tx,
};

const NAMES = [
  "shopping.createShareLink",
  "shopping.regenerateShareLink",
  "shopping.revokeShareLink",
  "shopping.getShareStatus",
  "shopping.revealShareLink",
];
const FN: Record<string, keyof typeof m> = {
  "shopping.createShareLink": "createShareLink",
  "shopping.regenerateShareLink": "regenerateShareLink",
  "shopping.revokeShareLink": "revokeShareLink",
  "shopping.getShareStatus": "getShareStatus",
  "shopping.revealShareLink": "revealShareLink",
};
const SPEC_ASSISTANT_SHOPPING = [
  "shopping.addItem",
  "shopping.checkItem",
  "shopping.listItems",
];

const prepare = (name: string, params: unknown, channel = "web" as const) =>
  prepareAction(registry, name, params, channel);
const nothingCalled = () =>
  Object.values(m).flatMap((fn) => fn.mock.calls).length === 0;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("actions de partage : déclaration", () => {
  it("déclare les cinq actions, rangées au registre", () => {
    expect(shoppingShareActions.map((a) => a.name)).toEqual(NAMES);
    for (const action of shoppingShareActions) {
      expect(registry.get(action.name), action.name).toBe(action);
    }
  });

  it("sont du canal web seulement, revealShareLink en lecture compris", () => {
    for (const action of shoppingShareActions) {
      expect(action.channels, action.name).toEqual(["web"]);
    }
    expect(registry.get("shopping.revealShareLink")?.access).toBe("read");
    expect(registry.get("shopping.getShareStatus")?.access).toBe("read");
  });

  it("le canal assistant reste exactement celui de la spec côté shopping", () => {
    const names = [...registry.values()]
      .filter((a) => a.channels.includes("assistant"))
      .map((a) => a.name)
      .filter((n) => n.startsWith("shopping."))
      .sort();

    expect(names).toEqual(SPEC_ASSISTANT_SHOPPING);
  });

  it("toToolDefinitions n'expose aucune action de partage, à aucun canal autre que web", () => {
    for (const channel of ["assistant", "whatsapp", "slack", "mcp"]) {
      const tools = toToolDefinitions(channel as "assistant").map(
        (t) => t.name,
      );
      expect(
        tools.filter((n) => /ShareLink|ShareStatus/.test(n)),
        channel,
      ).toEqual([]);
    }
  });

  it("une action de partage est inconnue pour l'assistant et n'exécute rien", () => {
    for (const name of NAMES) {
      expect(() => prepare(name, {}, "assistant" as "web"), name).toThrow(
        expect.objectContaining({ code: "unknown_action" }),
      );
    }
    expect(nothingCalled()).toBe(true);
  });

  it("aucune action guest.* n'existe au registre", () => {
    expect([...registry.keys()].filter((n) => /^guest\./i.test(n))).toEqual([]);
  });

  it("toute action dont le nom contient ShareLink ne déclare que le canal web (casse si un canal s'ajoute)", () => {
    const shareLinkActions = [...registry.values()].filter((a) =>
      a.name.includes("ShareLink"),
    );

    expect(shareLinkActions.length).toBe(4);
    for (const action of shareLinkActions) {
      expect(action.channels, action.name).toEqual(["web"]);
    }
  });

  it("chaque action a une description française et anglaise non vides, distinctes", () => {
    const english = en.actions.shoppingShare as Record<string, string>;
    const french = fr.actions.shoppingShare as Record<string, string>;

    for (const action of shoppingShareActions) {
      const key = action.name.slice("shopping.".length);
      expect(action.description).toBe(`actions.shoppingShare.${key}`);
      expect(english[key]?.trim(), `${key} (en)`).toBeTruthy();
      expect(french[key]?.trim(), `${key} (fr)`).toBeTruthy();
      expect(french[key]).not.toBe(english[key]);
    }
    expect(Object.keys(english).sort()).toEqual(
      NAMES.map((n) => n.slice(9)).sort(),
    );
  });
});

describe("actions de partage : paramètres", () => {
  it("n'acceptent aucun paramètre : ni identifiant de lien, ni workspaceId, ni jeton", () => {
    for (const name of NAMES) {
      expect(() => prepare(name, {}), name).not.toThrow();
      for (const extra of [
        "workspaceId",
        "workspace_id",
        "userId",
        "origin",
        "listId",
        "linkId",
        "token",
      ]) {
        expect(
          () => prepare(name, { [extra]: LINK }),
          `${name} + ${extra}`,
        ).toThrow(expect.objectContaining({ code: "invalid_params" }));
      }
      expect(() => prepare(name, null), name).toThrow(
        expect.objectContaining({ code: "invalid_params" }),
      );
    }
    expect(nothingCalled()).toBe(true);
  });
});

describe("actions de partage : contexte et isolation", () => {
  it("refusent un contexte sans session ni appartenance (workspace, utilisateur, transaction, origine) sans rien appeler", async () => {
    const broken = [
      { ...CTX, workspaceId: "" },
      { ...CTX, workspaceId: "pas-un-uuid" },
      { ...CTX, userId: "" },
      { ...CTX, tx: undefined as unknown as UserTx },
      { ...CTX, origin: undefined as unknown as "app" },
    ];

    for (const name of NAMES) {
      const prepared = prepare(name, {});
      for (const ctx of broken) {
        await expect(invokeAction(prepared, ctx), name).rejects.toMatchObject({
          code: "missing_context",
        });
      }
    }
    expect(nothingCalled()).toBe(true);
  });

  it("revealShareLink refuse sans session : contexte vide, aucun déchiffrement", async () => {
    const prepared = prepare("shopping.revealShareLink", {});

    await expect(
      invokeAction(prepared, {} as unknown as typeof CTX),
    ).rejects.toMatchObject({ code: "missing_context" });
    expect(m.revealShareLink).not.toHaveBeenCalled();
  });

  it("chaque action n'appelle qu'une fonction du module, avec le workspace du contexte et sa transaction", async () => {
    for (const workspaceId of [WORKSPACE, OTHER_WORKSPACE]) {
      for (const name of NAMES) {
        vi.clearAllMocks();
        for (const fn of Object.values(m)) fn.mockResolvedValue("ok");

        await invokeAction(prepare(name, {}), { ...CTX, workspaceId });

        const called = Object.entries(m).filter(([, f]) => f.mock.calls.length);
        expect(
          called.map(([n]) => n),
          name,
        ).toEqual([FN[name]]);
        expect(m[FN[name]].mock.calls[0], name).toEqual([workspaceId, tx]);
      }
    }
  });
});

describe("actions de partage : jeton", () => {
  it("le jeton en clair n'est rendu que par create, regenerate et reveal, tel que le module le donne", async () => {
    const link = { token: "jeton-clair", revealable: true };
    m.createShareLink.mockResolvedValue({ created: true, ...link });
    m.regenerateShareLink.mockResolvedValue(link);
    m.revealShareLink.mockResolvedValue({
      revealable: true,
      token: "jeton-clair",
    });
    m.getShareStatus.mockResolvedValue({
      active: true,
      createdAt: null,
      revealable: true,
    });
    m.revokeShareLink.mockResolvedValue(undefined);

    const results: Record<string, string> = {};
    for (const name of NAMES) {
      results[name] = JSON.stringify(
        (await invokeAction(prepare(name, {}), CTX)) ?? null,
      );
    }

    expect(
      NAMES.filter((n) => results[n].includes("jeton-clair")).sort(),
    ).toEqual([
      "shopping.createShareLink",
      "shopping.regenerateShareLink",
      "shopping.revealShareLink",
    ]);
  });
});
