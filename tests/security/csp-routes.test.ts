// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import nextConfig from "../../next.config";
import proxy from "../../src/proxy";

const ORIGIN = "http://localhost:3000";
const TOKEN = "Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmF";
const ABLY_ROUTES = ["/lists/shopping", "/lists/shopping/", `/l/${TOKEN}`];
const OTHER_ROUTES = [
  "/",
  "/tasks",
  "/lists",
  "/lists/wishlist",
  "/lists/shopping/x",
  "/lists/shoppingx",
  "/login",
  "/dashboard",
  "/l",
  `/l/${TOKEN}/x`,
];
const ABLY = /ably/;

beforeEach(() => {
  vi.stubEnv("NEON_AUTH_BASE_URL", "https://auth.example.test/neondb/auth");
  vi.stubEnv("NEON_AUTH_COOKIE_SECRET", "s".repeat(32));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 200 })),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function csp(path: string) {
  const response = await proxy(new NextRequest(new URL(path, ORIGIN)));
  return response.headers.get("content-security-policy")!;
}
function directives(policy: string) {
  return new Map(
    policy.split("; ").map((part) => {
      const [name, ...values] = part.split(" ");
      return [name, values] as const;
    }),
  );
}
const without = (policy: string, name: string) =>
  [...directives(policy)].filter(([key]) => key !== name);
const nonceOf = (policy: string) => /'nonce-([^']+)'/.exec(policy)![1];

describe("CSP par route : origines Ably", () => {
  it.each(ABLY_ROUTES)(
    "%s : connect-src ouvre Ably en HTTPS et WSS",
    async (path) => {
      const sources = directives(await csp(path)).get("connect-src")!;

      expect(sources).toEqual(
        expect.arrayContaining([
          "'self'",
          "https://main.realtime.ably.net",
          "wss://main.realtime.ably.net",
          "https://main.a.fallback.ably-realtime.com",
          "wss://main.e.fallback.ably-realtime.com",
          "https://internet-up.ably-realtime.com",
        ]),
      );
      expect(sources).not.toContain("wss://internet-up.ably-realtime.com");
      expect(sources).toHaveLength(1 + 13);
      // Aucun joker ni schéma générique.
      for (const source of sources.slice(1))
        expect(source).toMatch(
          /^((https|wss):\/\/main\.[a-z.-]+|https:\/\/internet-up\.ably-realtime\.com)$/,
        );
    },
  );

  it.each(OTHER_ROUTES)("%s : aucune origine Ably", async (path) => {
    expect(await csp(path)).not.toMatch(ABLY);
  });

  it("le nonce reste en place, différent à chaque requête, sans unsafe-inline", async () => {
    for (const path of ABLY_ROUTES) {
      const policy = await csp(path);
      const map = directives(policy);
      expect(map.get("script-src")).toContain(`'nonce-${nonceOf(policy)}'`);
      expect(map.get("script-src")).not.toContain("'unsafe-inline'");
      expect(map.get("style-src")).not.toContain("'unsafe-inline'");
    }
    expect(nonceOf(await csp("/lists/shopping"))).not.toBe(
      nonceOf(await csp("/lists/shopping")),
    );
  });

  it("aucune autre directive ne change (route Ably = route ordinaire moins connect-src)", async () => {
    const ordinary = (await csp("/tasks")).replace(/'nonce-[^']+'/g, "N");
    const shopping = (await csp("/lists/shopping")).replace(
      /'nonce-[^']+'/g,
      "N",
    );
    expect(without(shopping, "connect-src")).toEqual(
      without(ordinary, "connect-src"),
    );
  });

  it("/l/* : img-src reste 'self' seul, aucun https: générique", async () => {
    const policy = await csp(`/l/${TOKEN}`);

    expect(directives(policy).get("img-src")).toEqual(["'self'"]);
    expect(policy).not.toMatch(/\bhttps:(\s|;|$)/);
    expect(
      without(policy, "connect-src").filter(([, v]) =>
        v.some((s) => /^(https?|wss?):/.test(s) || s === "*"),
      ),
    ).toEqual([]);
  });

  it("les origines sont les mêmes quel que soit le préfixe d'environnement des canaux", async () => {
    const before = await csp("/lists/shopping");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("ABLY_CHANNEL_PREFIX", "preview-abc");
    const after = await csp("/lists/shopping");

    expect(directives(after).get("connect-src")).toEqual(
      directives(before).get("connect-src"),
    );
  });

  it("aucune origine Ably dans les en-têtes posés par next.config", async () => {
    const rules = await nextConfig.headers!();

    expect(JSON.stringify(rules)).not.toMatch(ABLY);
  });
});
