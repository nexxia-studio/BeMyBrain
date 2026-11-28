// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const guestReadList = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());
const unstableRethrow = vi.hoisted(() => vi.fn());

vi.mock("@/db/guest-db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/db/guest-db")>()),
  guestReadList,
}));
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("next/navigation", () => ({ unstable_rethrow: unstableRethrow }));

import { GuestDbError } from "@/db/guest-db";
import { TOKEN_TTL_MS } from "@/modules/shopping/realtime";

import { getGuestRealtimeToken } from "./realtime-token";
import { CHECK_LIMIT, resetCheckLimit } from "./rate-limit";
import { hashGuestToken } from "./token";

const TOKEN = "Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmF";
const FAKE_SECRET = "s3cr3t-factice-pour-les-tests";
const CHANNEL = "11111111-1111-4111-8111-111111111111";
const OTHER_CHANNEL = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.resetAllMocks();
  resetCheckLimit();
  vi.stubEnv("ABLY_API_KEY", `AbCd12.EfGh34:${FAKE_SECRET}`);
  vi.stubEnv("VERCEL_ENV", "preview");
  guestReadList.mockResolvedValue({ channel_id: CHANNEL, rev: 4 });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getGuestRealtimeToken", () => {
  it("jeton subscribe seul sur le canal préfixé de SA liste, 10 minutes", async () => {
    const result = await getGuestRealtimeToken(TOKEN);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(guestReadList).toHaveBeenCalledWith(hashGuestToken(TOKEN));
    expect(result.channel).toBe(`preview:shopping:${CHANNEL}`);
    expect(JSON.parse(result.tokenRequest.capability)).toEqual({
      [`preview:shopping:${CHANNEL}`]: ["subscribe"],
    });
    expect(result.tokenRequest.ttl).toBe(TOKEN_TTL_MS);
  });

  it("un jeton d'un autre canal est refusé : le canal d'une autre liste n'est jamais couvert", async () => {
    const result = await getGuestRealtimeToken(TOKEN);

    if (!result.ok) throw new Error("jeton attendu");
    const capability = JSON.parse(result.tokenRequest.capability) as Record<
      string,
      string[]
    >;
    expect(capability[`preview:shopping:${OTHER_CHANNEL}`]).toBeUndefined();
    expect(capability[`prod:shopping:${CHANNEL}`]).toBeUndefined();
    expect(Object.keys(capability)).toHaveLength(1);
  });

  it("le canal vient de la base : un second argument du client n'y change rien", async () => {
    const call = getGuestRealtimeToken as (
      ...args: unknown[]
    ) => Promise<unknown>;

    const result = (await call(TOKEN, OTHER_CHANNEL)) as { channel: string };

    expect(result.channel).toBe(`preview:shopping:${CHANNEL}`);
  });

  it("lien révoqué ou inconnu : aucun jeton", async () => {
    guestReadList.mockRejectedValue(new GuestDbError("invalid-link", "GL001"));

    expect(await getGuestRealtimeToken(TOKEN)).toEqual({
      ok: false,
      code: "invalid-link",
    });
  });

  it("jeton mal formé : refusé sans requête", async () => {
    expect(await getGuestRealtimeToken("court")).toEqual({
      ok: false,
      code: "invalid-link",
    });
    expect(guestReadList).not.toHaveBeenCalled();
  });

  it("frein : au-delà de la limite, plus de jeton et plus de requête", async () => {
    for (let i = 0; i < CHECK_LIMIT; i++) await getGuestRealtimeToken(TOKEN);
    guestReadList.mockClear();

    expect(await getGuestRealtimeToken(TOKEN)).toEqual({
      ok: false,
      code: "rate-limited",
    });
    expect(guestReadList).not.toHaveBeenCalled();
  });

  it("sans ABLY_API_KEY : indisponible, sans erreur", async () => {
    vi.stubEnv("ABLY_API_KEY", "");

    expect(await getGuestRealtimeToken(TOKEN)).toEqual({
      ok: false,
      code: "unavailable",
    });
  });

  it("panne de la base : indisponible, ni jeton ni clé dans le résultat ni le journal", async () => {
    guestReadList.mockRejectedValue(new GuestDbError("unavailable"));

    const result = await getGuestRealtimeToken(TOKEN);

    expect(result).toEqual({ ok: false, code: "unavailable" });
    const out = JSON.stringify([
      result,
      vi.mocked(console.error).mock.calls,
      captureException.mock.calls.map(([e, h]) => [(e as Error).message, h]),
    ]);
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain(hashGuestToken(TOKEN));
    expect(out).not.toContain(FAKE_SECRET);
  });

  it("la clé secrète n'est jamais dans le résultat", async () => {
    expect(JSON.stringify(await getGuestRealtimeToken(TOKEN))).not.toContain(
      FAKE_SECRET,
    );
  });
});
