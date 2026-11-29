// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requireSessionWithToken = vi.hoisted(() => vi.fn());
const redirectIfRejectedToken = vi.hoisted(() => vi.fn());
const loadShoppingChannel = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({
  requireSessionWithToken,
  redirectIfRejectedToken,
}));
vi.mock("@/modules/shopping/load", () => ({ loadShoppingChannel }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import { getShoppingRealtimeToken } from "./realtime-token";

const WS = "33333333-3333-4333-8333-333333333333";
const CHANNEL = "11111111-1111-4111-8111-111111111111";
const FAKE_SECRET = "s3cr3t-factice-pour-les-tests";

beforeEach(() => {
  vi.resetAllMocks();
  requireSessionWithToken.mockResolvedValue({
    session: { workspaceId: WS },
    token: "jwt",
  });
  loadShoppingChannel.mockResolvedValue({ channelId: CHANNEL, rev: 2 });
  vi.stubEnv("ABLY_API_KEY", `AbCd12.EfGh34:${FAKE_SECRET}`);
  vi.stubEnv("VERCEL_ENV", "production");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getShoppingRealtimeToken", () => {
  it("jeton subscribe seul sur le canal prod: de SA liste, lu pour le workspace de la session", async () => {
    const result = await getShoppingRealtimeToken();

    expect(loadShoppingChannel).toHaveBeenCalledWith("jwt", WS);
    if (!result.ok) throw new Error("jeton attendu");
    expect(result.channel).toBe(`prod:shopping:${CHANNEL}`);
    expect(JSON.parse(result.tokenRequest.capability)).toEqual({
      [`prod:shopping:${CHANNEL}`]: ["subscribe"],
    });
    expect(result.tokenRequest.ttl).toBe(600_000);
  });

  it("exige la session d'abord : sans session, rien n'est lu", async () => {
    requireSessionWithToken.mockRejectedValue(new Error("redirect"));

    await expect(getShoppingRealtimeToken()).rejects.toThrow();

    expect(loadShoppingChannel).not.toHaveBeenCalled();
  });

  it("aucun argument : le canal ne peut pas venir du client", () => {
    expect(getShoppingRealtimeToken.length).toBe(0);
  });

  it("sans liste ou sans clé Ably : indisponible, sans erreur", async () => {
    loadShoppingChannel.mockResolvedValue(null);
    expect(await getShoppingRealtimeToken()).toEqual({
      ok: false,
      code: "unavailable",
    });

    loadShoppingChannel.mockResolvedValue({ channelId: CHANNEL, rev: 1 });
    vi.stubEnv("ABLY_API_KEY", "");
    expect(await getShoppingRealtimeToken()).toEqual({
      ok: false,
      code: "unavailable",
    });
  });

  it("panne de lecture : indisponible, sans l'erreur ni la clé dans le résultat et le journal", async () => {
    loadShoppingChannel.mockRejectedValue(
      new Error(`hôte ep-x ${FAKE_SECRET}`),
    );

    const result = await getShoppingRealtimeToken();

    expect(result).toEqual({ ok: false, code: "unavailable" });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      FAKE_SECRET,
    );
    expect(redirectIfRejectedToken).toHaveBeenCalledTimes(1);
  });
});
