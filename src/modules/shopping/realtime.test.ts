// @vitest-environment node
import { createHttpClient } from "@ably/pubsub-server";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

import {
  createSubscribeAuth,
  publishRev,
  reportRealtimeFailure,
  resetRealtimeReports,
  TOKEN_TTL_MS,
} from "./realtime";

// Client Ably factice : `fetch` simulé, aucune clé réelle, aucun appel réseau. La clé ci-dessous est inventée.
const FAKE_SECRET = "s3cr3t-factice-pour-les-tests";
const FAKE_KEY = `AbCd12.EfGh34:${FAKE_SECRET}`;
const ID = "0b9f6d3e-7c1a-4e2b-9a55-3f2d1c0b8a77";
const OTHER_ID = "5c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ captureException }));

const fetchMock = vi.fn();
let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response("{}", { status: 201 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("ABLY_API_KEY", FAKE_KEY);
  vi.stubEnv("VERCEL_ENV", "preview");
  captureException.mockClear();
  resetRealtimeReports();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  consoleError.mockRestore();
});

/** Tout ce qui a pu sortir : journal, Sentry, résultat. */
function everythingLogged(): string {
  return JSON.stringify([
    consoleError.mock.calls.map((call) =>
      call.map((arg) => (arg instanceof Error ? arg.message : arg)),
    ),
    captureException.mock.calls.map(([error, hint]) => [
      (error as Error).message,
      hint,
    ]),
  ]);
}

describe("publishRev", () => {
  it("publie sur le canal préfixé de l'environnement, `{ rev }` seul", async () => {
    await publishRev(ID, 7);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      `https://rest.ably.io/channels/${encodeURIComponent(`preview:shopping:${ID}`)}/messages`,
    );
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ data: { rev: 7 } });
  });

  it("déclare le côté serveur (sinon un compte MAU refuse la publication)", async () => {
    await publishRev(ID, 7);

    expect(fetchMock.mock.calls[0]![1].headers["ably-agent"]).toBe(
      "ably-pubsub-server",
    );
  });

  it("le préfixe suit VERCEL_ENV : production → prod:, absent → dev:", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    await publishRev(ID, 1);
    vi.stubEnv("VERCEL_ENV", "");
    await publishRev(ID, 1);

    expect(fetchMock.mock.calls[0]![0]).toContain(
      encodeURIComponent(`prod:shopping:${ID}`),
    );
    expect(fetchMock.mock.calls[1]![0]).toContain(
      encodeURIComponent(`dev:shopping:${ID}`),
    );
  });

  it("la clé part dans l'en-tête Authorization seulement, jamais dans l'URL ni le corps", async () => {
    await publishRev(ID, 3);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(init.headers.authorization).toBe(
      `Basic ${Buffer.from(FAKE_KEY).toString("base64")}`,
    );
    expect(String(url)).not.toContain(FAKE_SECRET);
    expect(init.body).not.toContain(FAKE_SECRET);
  });

  it("un délai court borne l'appel", async () => {
    await publishRev(ID, 1);

    expect(fetchMock.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
  });

  it("sans ABLY_API_KEY : ignoré, aucun appel, aucune erreur, rien signalé", async () => {
    vi.stubEnv("ABLY_API_KEY", "");

    await expect(publishRev(ID, 1)).resolves.toBeUndefined();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([
    [
      "réseau coupé",
      () => fetchMock.mockRejectedValue(new Error(`boom ${FAKE_KEY}`)),
    ],
    [
      "refus d'Ably (401)",
      () =>
        fetchMock.mockResolvedValue(
          new Response(`erreur ${FAKE_KEY}`, { status: 401 }),
        ),
    ],
    [
      "délai dépassé",
      () => fetchMock.mockRejectedValue(new DOMException("t", "TimeoutError")),
    ],
  ])(
    "échec (%s) : ne lève pas, signalé une fois, sans la clé ni l'identifiant",
    async (_name, arrange) => {
      arrange();

      await expect(publishRev(ID, 1)).resolves.toBeUndefined();
      await expect(publishRev(OTHER_ID, 2)).resolves.toBeUndefined();

      expect(captureException).toHaveBeenCalledTimes(1);
      const logged = everythingLogged();
      expect(logged).not.toContain(FAKE_SECRET);
      expect(logged).not.toContain("AbCd12");
      expect(logged).not.toContain(ID);
      expect(logged).not.toContain(OTHER_ID);
    },
  );

  it("une raison bénigne (read) ne consomme pas le signalement d'une vraie panne (réseau)", async () => {
    reportRealtimeFailure("read");
    reportRealtimeFailure("read");
    fetchMock.mockRejectedValue(new DOMException("t", "TimeoutError"));

    await publishRev(ID, 1);
    await publishRev(ID, 2);

    expect(captureException).toHaveBeenCalledTimes(2);
    const messages = captureException.mock.calls.map(([e]) =>
      String(e.message),
    );
    expect(messages[0]).toContain("Lecture");
    expect(messages[1]).toContain("Publication");
  });

  it("clé mal formée (sans secret) : ignorée sans erreur, signalée sans la valeur", async () => {
    vi.stubEnv("ABLY_API_KEY", "pas-une-cle");

    await expect(publishRev(ID, 1)).resolves.toBeUndefined();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(everythingLogged()).not.toContain("pas-une-cle");
  });

  it("identifiant de canal invalide : ne lève pas, rien n'est envoyé", async () => {
    await expect(publishRev("pas-un-uuid", 1)).resolves.toBeUndefined();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rev invalide (négatif, fractionnaire) : rien n'est envoyé", async () => {
    await publishRev(ID, -1);
    await publishRev(ID, 1.5);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

type Capability = Record<string, string[]>;

describe("createSubscribeAuth", () => {
  it("jeton subscribe seul, sur le seul canal préfixé, 10 minutes", () => {
    const auth = createSubscribeAuth(ID, "owner")!;

    expect(auth.channel).toBe(`preview:shopping:${ID}`);
    expect(JSON.parse(auth.tokenRequest.capability)).toEqual({
      [`preview:shopping:${ID}`]: ["subscribe"],
    });
    expect(auth.tokenRequest.ttl).toBe(TOKEN_TTL_MS);
    expect(TOKEN_TTL_MS).toBe(10 * 60 * 1000);
  });

  it("un jeton émis sur une preview ne couvre aucun canal prod: ni dev:", () => {
    const capability = JSON.parse(
      createSubscribeAuth(ID, "owner")!.tokenRequest.capability,
    ) as Capability;

    const channels = Object.keys(capability);
    expect(channels).toHaveLength(1);
    expect(channels.some((c) => c.startsWith("prod:"))).toBe(false);
    expect(channels.some((c) => c.startsWith("dev:"))).toBe(false);
    expect(channels.some((c) => c.includes("*"))).toBe(false);
  });

  it("le jeton d'une liste ne couvre pas le canal d'une autre liste", () => {
    const capability = JSON.parse(
      createSubscribeAuth(ID, "owner")!.tokenRequest.capability,
    ) as Capability;

    expect(capability[`preview:shopping:${OTHER_ID}`]).toBeUndefined();
  });

  it("ni publish, ni presence, ni history", () => {
    const raw = createSubscribeAuth(ID, "owner")!.tokenRequest.capability;

    expect(raw).not.toMatch(/publish|presence|history|\*/);
  });

  it("la signature est celle du SDK Ably (même texte signé, même HMAC)", async () => {
    const auth = createSubscribeAuth(ID, "owner")!;
    const { keyName, ttl, capability, clientId, timestamp, nonce, mac } =
      auth.tokenRequest;

    const reference = await createHttpClient({
      key: FAKE_KEY,
    }).auth.createTokenRequest(
      { ttl, capability, clientId, timestamp, nonce },
      { key: FAKE_KEY },
    );

    expect(reference).toMatchObject({
      keyName,
      ttl,
      capability,
      clientId,
      timestamp,
      nonce,
      mac,
    });
  });

  it("clientId pseudonyme et stable : même liste et même rôle = même identifiant, rôles et listes distincts", () => {
    const first = createSubscribeAuth(ID, "owner")!.tokenRequest.clientId;
    const again = createSubscribeAuth(ID, "owner", Date.now() + 1)!.tokenRequest
      .clientId;
    const guest = createSubscribeAuth(ID, "guest")!.tokenRequest.clientId;
    const other = createSubscribeAuth(
      "0f0e0d0c-0b0a-4908-8706-050403020100",
      "owner",
    )!.tokenRequest.clientId;

    expect(first).toMatch(/^owner-[0-9a-f]{16}$/);
    expect(guest).toMatch(/^guest-[0-9a-f]{16}$/);
    expect(again).toBe(first);
    expect(other).not.toBe(first);
    expect(first).not.toContain(ID);
  });

  it("le résultat ne contient ni la clé ni son secret", () => {
    expect(JSON.stringify(createSubscribeAuth(ID, "owner"))).not.toContain(
      FAKE_SECRET,
    );
  });

  it("sans ABLY_API_KEY : null, sans erreur ni signalement", () => {
    vi.stubEnv("ABLY_API_KEY", "");

    expect(createSubscribeAuth(ID, "owner")).toBeNull();
    expect(captureException).not.toHaveBeenCalled();
  });

  it("identifiant de canal invalide : refusé (aucun jeton)", () => {
    expect(() => createSubscribeAuth("prod:shopping:x", "owner")).toThrow();
  });
});
