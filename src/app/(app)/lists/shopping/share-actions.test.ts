// @vitest-environment node
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireSessionWithToken = vi.hoisted(() => vi.fn());
const runActionWithToken = vi.hoisted(() => vi.fn());
const requestHeaders = vi.hoisted(() => vi.fn());
const redirectIfRejectedToken = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({
  requireSessionWithToken,
  redirectIfRejectedToken,
}));
vi.mock("@/modules/actions/run", () => ({ runActionWithToken }));
vi.mock("@/modules/shopping/write-signal", () => ({
  channelBeforeWrite: vi.fn(async () => null),
  signalAfterWrite: vi.fn(),
}));
vi.mock("@/lib/defer-after-response", () => ({
  deferAfterResponse: async (task: () => unknown) => {
    await task();
  },
}));
vi.mock("@/lib/locale-cookie", () => ({ syncLocaleCookie: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/headers", () => ({ headers: requestHeaders }));

import * as shareActions from "./share-actions";

const SESSION = {
  userId: "dc42fa70-09a7-4038-a3bb-f61dda854910",
  workspaceId: "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b",
  workspaceName: "BeMyBrain",
};
// Jeton témoin : 43 caractères base64url.
const TOKEN = "Tj3kQ9xW2mZpL7vNcR5yB8dFhG1aSeU4oIuXtYwK0Jq";
const ORIGIN = "https://bemybrain.test";

type Registry = Record<string, unknown>;

function registry(results: Registry) {
  runActionWithToken.mockImplementation(async (_t, _w, _o, name: string) => {
    if (!(name in results)) throw new Error("action inattendue");
    return {
      name,
      access: /Status|reveal/.test(name) ? "read" : "write",
      result: results[name],
    };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  redirectIfRejectedToken.mockResolvedValue(undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  requireSessionWithToken.mockResolvedValue({
    session: SESSION,
    token: "eyJ.jwt.signe",
  });
  requestHeaders.mockResolvedValue(
    new Headers({ host: "bemybrain.test", "x-forwarded-proto": "https" }),
  );
});

describe("Server Actions du partage", () => {
  it("créer renvoie le lien composé côté serveur et son QR, jamais le jeton seul", async () => {
    registry({
      "shopping.createShareLink": {
        created: true,
        linkId: "11111111-1111-4111-8111-111111111111",
        token: TOKEN,
        revealable: true,
        keyRejected: false,
      },
    });
    const outcome = await shareActions.createShoppingShareLink();
    expect(outcome).toEqual({
      ok: true,
      view: {
        state: "link",
        url: `${ORIGIN}/l/${TOKEN}`,
        qr: expect.stringMatching(/^data:image\/svg\+xml/),
        revealable: true,
      },
    });
    expect(JSON.stringify(outcome)).not.toContain("linkId");
    expect(runActionWithToken).toHaveBeenCalledWith(
      "eyJ.jwt.signe",
      SESSION.workspaceId,
      "app",
      "shopping.createShareLink",
      {},
    );
  });

  it("charger : sans lien actif, rien à afficher ; avec lien, réaffiche par revealShareLink", async () => {
    registry({
      "shopping.getShareStatus": {
        active: false,
        createdAt: null,
        revealable: false,
      },
    });
    expect(await shareActions.loadShoppingShare()).toEqual({
      ok: true,
      view: { state: "none" },
    });

    registry({
      "shopping.getShareStatus": {
        active: true,
        createdAt: new Date(),
        revealable: true,
      },
      "shopping.revealShareLink": { revealable: true, token: TOKEN },
    });
    const outcome = await shareActions.loadShoppingShare();
    expect(outcome).toMatchObject({
      ok: true,
      view: { state: "link", url: `${ORIGIN}/l/${TOKEN}`, revealable: true },
    });
  });

  it("clé absente ou refusée : lien actif non réaffichable, sans jeton ni erreur", async () => {
    registry({
      "shopping.getShareStatus": {
        active: true,
        createdAt: new Date(),
        revealable: true,
      },
      "shopping.revealShareLink": { revealable: false, keyRejected: true },
    });
    expect(await shareActions.loadShoppingShare()).toEqual({
      ok: true,
      view: { state: "hidden", keyRejected: true },
    });
  });

  it("créer sans clé : lien montré une fois, revealable faux ; lien déjà actif : réaffiché", async () => {
    registry({
      "shopping.createShareLink": {
        created: true,
        linkId: "11111111-1111-4111-8111-111111111111",
        token: TOKEN,
        revealable: false,
        keyRejected: false,
      },
    });
    expect(await shareActions.createShoppingShareLink()).toMatchObject({
      ok: true,
      view: { state: "link", revealable: false },
    });

    registry({
      "shopping.createShareLink": {
        created: false,
        status: { active: true, createdAt: new Date(), revealable: true },
      },
      "shopping.revealShareLink": { revealable: true, token: TOKEN },
    });
    expect(await shareActions.createShoppingShareLink()).toMatchObject({
      ok: true,
      view: { state: "link", url: `${ORIGIN}/l/${TOKEN}` },
    });
  });

  it("régénérer renvoie le nouveau lien ; révoquer revient à « pas de lien »", async () => {
    registry({
      "shopping.regenerateShareLink": {
        linkId: "11111111-1111-4111-8111-111111111111",
        token: TOKEN,
        revealable: true,
        keyRejected: false,
      },
      "shopping.revokeShareLink": null,
    });
    expect(await shareActions.regenerateShoppingShareLink()).toMatchObject({
      ok: true,
      view: { state: "link", url: `${ORIGIN}/l/${TOKEN}` },
    });
    expect(await shareActions.revokeShoppingShareLink()).toEqual({
      ok: true,
      view: { state: "none" },
    });
  });

  it("le résultat ne contient ni hachage ni chiffré, même si le registre en renvoyait", async () => {
    registry({
      "shopping.regenerateShareLink": {
        linkId: "11111111-1111-4111-8111-111111111111",
        token: TOKEN,
        revealable: true,
        keyRejected: false,
        tokenHash: "deadbeef",
        tokenCiphertext: "v1.secret",
      },
    });
    const text = JSON.stringify(
      await shareActions.regenerateShoppingShareLink(),
    );
    expect(text).not.toMatch(/deadbeef|v1\.secret|tokenHash|tokenCiphertext/);
  });

  it("l'origine du lien vient des en-têtes de la requête, aucune action n'accepte d'argument", async () => {
    for (const action of Object.values(shareActions))
      expect((action as (...args: unknown[]) => unknown).length).toBe(0);
    requestHeaders.mockResolvedValue(
      new Headers({
        host: "preview-abc.vercel.test",
        "x-forwarded-proto": "https",
      }),
    );
    registry({
      "shopping.regenerateShareLink": {
        linkId: "x",
        token: TOKEN,
        revealable: true,
        keyRejected: false,
      },
    });
    const outcome = await shareActions.regenerateShoppingShareLink();
    expect(outcome).toMatchObject({
      view: { url: `https://preview-abc.vercel.test/l/${TOKEN}` },
    });
  });

  it("en production, l'origine du lien est celle de VERCEL_PROJECT_PRODUCTION_URL, jamais un hôte forgé", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "bemybrain.prod.test");
    requestHeaders.mockResolvedValue(
      new Headers({
        host: "bemybrain.prod.test",
        "x-forwarded-host": "evil.test",
        "x-forwarded-proto": "https",
      }),
    );
    registry({
      "shopping.regenerateShareLink": {
        linkId: "x",
        token: TOKEN,
        revealable: true,
        keyRejected: false,
      },
    });

    const outcome = await shareActions.regenerateShoppingShareLink();

    expect(outcome).toMatchObject({
      view: { url: `https://bemybrain.prod.test/l/${TOKEN}` },
    });
    vi.unstubAllEnvs();
  });

  it("en production sans la variable, retombe sur les en-têtes ; en preview la variable est ignorée", async () => {
    registry({
      "shopping.regenerateShareLink": {
        linkId: "x",
        token: TOKEN,
        revealable: true,
        keyRejected: false,
      },
    });
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    const fallback = await shareActions.regenerateShoppingShareLink();
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "bemybrain.prod.test");
    const preview = await shareActions.regenerateShoppingShareLink();
    vi.unstubAllEnvs();

    expect(fallback).toMatchObject({
      view: { url: `https://bemybrain.test/l/${TOKEN}` },
    });
    expect(preview).toMatchObject({
      view: { url: `https://bemybrain.test/l/${TOKEN}` },
    });
  });

  it("origine illisible ou jeton de forme inattendue : échec sans exception ni jeton", async () => {
    requestHeaders.mockResolvedValue(new Headers({ host: "bemybrain.test" }));
    registry({
      "shopping.regenerateShareLink": {
        linkId: "x",
        token: TOKEN,
        revealable: true,
        keyRejected: false,
      },
    });
    expect(await shareActions.regenerateShoppingShareLink()).toEqual({
      ok: false,
    });

    requestHeaders.mockResolvedValue(
      new Headers({ host: "bemybrain.test", "x-forwarded-proto": "https" }),
    );
    registry({
      "shopping.regenerateShareLink": {
        linkId: "x",
        token: "../evil?x=1",
        revealable: true,
        keyRejected: false,
      },
    });
    expect(await shareActions.regenerateShoppingShareLink()).toEqual({
      ok: false,
    });
    const logged = JSON.stringify([
      vi.mocked(console.error).mock.calls,
      vi.mocked(console.warn).mock.calls,
    ]);
    expect(logged).not.toContain(TOKEN);
  });

  it("une panne du registre devient { ok: false } sans journaliser le jeton", async () => {
    runActionWithToken.mockRejectedValue(new Error(`boom ${TOKEN}`));
    expect(await shareActions.loadShoppingShare()).toEqual({ ok: false });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      TOKEN,
    );
  });

  it("refuse sans session par une redirection, sans lancer d'action", async () => {
    const redirectError = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/login;307;",
    });
    requireSessionWithToken.mockRejectedValue(redirectError);
    for (const action of Object.values(shareActions)) {
      const error = await (action as () => Promise<unknown>)().catch(
        (reason: unknown) => reason,
      );
      expect(isRedirectError(error)).toBe(true);
    }
    expect(runActionWithToken).not.toHaveBeenCalled();
  });

  it("relance les erreurs de contrôle de Next au lieu de les avaler", async () => {
    const redirectError = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/login;307;",
    });
    runActionWithToken.mockRejectedValue(redirectError);
    requestHeaders.mockRejectedValue(redirectError);
    const error = await shareActions
      .createShoppingShareLink()
      .catch((reason: unknown) => reason);
    expect(isRedirectError(error)).toBe(true);
  });
});
