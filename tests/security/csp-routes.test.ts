// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import nextConfig from "../../next.config";
import proxy from "../../src/proxy";
import {
  contentSecurityPolicy,
  isWishlistPath,
} from "../../src/lib/security-headers";

const ORIGIN = "http://localhost:3000";
const TOKEN = "Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmF";
const LISTS_ROUTES = [
  "/lists",
  "/lists/",
  "/lists/shopping",
  "/lists/shopping/",
  "/lists/wishlist",
  "/lists/wishlist/",
  "/lists/wishlist/x",
  "/lists/bucket",
  "/lists/bucket/",
];
const ABLY_ROUTES = [...LISTS_ROUTES, `/l/${TOKEN}`];
const OTHER_ROUTES = [
  "/",
  "/tasks",
  "/listsx",
  "/lists-old",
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
  // ORIGIN + path (et non `new URL(path, ORIGIN)`, où `//x` serait un hôte). `new URL` résout `..` et `.`
  // avant le proxy, et c'est aussi ce que reçoit le vrai proxy : ces chemins arrivent déjà normalisés.
  const response = await proxy(new NextRequest(new URL(ORIGIN + path)));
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

describe("CSP par route : origines Ably (section lists et page invitée)", () => {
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

  it("section lists : seules connect-src et img-src diffèrent d'une route ordinaire", async () => {
    const ordinary = (await csp("/tasks")).replace(/'nonce-[^']+'/g, "N");
    for (const path of LISTS_ROUTES) {
      const section = (await csp(path)).replace(/'nonce-[^']+'/g, "N");
      const rest = (policy: string) =>
        without(policy, "connect-src").filter(([name]) => name !== "img-src");
      expect(rest(section)).toEqual(rest(ordinary));
    }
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

const WISHLIST_ROUTES = [
  "/lists/wishlist",
  "/lists/wishlist/",
  "/lists/wishlist/x",
  "/lists/wishlist/x/",
];
// Hors section lists (et hors page invitée, qui a son propre test) : jamais de https: dans img-src.
const NO_HTTPS_ROUTES = [
  `/l/${TOKEN}`,
  "/dashboard",
  "/login",
  "/settings",
  "/",
  "/tasks",
  "/listsx",
  "/lists-old",
  "/lists/wishlist%2f..%2fshopping",
  "/lists/wishlist/..%2fshopping",
  "/lists/wishlist/a%2fb",
  "//lists/wishlist",
  "/x/lists/wishlist",
];
const HTTPS_IMG = /(^|\s)https:(\s|$)/;
const normalized = (policy: string) => policy.replace(/'nonce-[^']+'/g, "N");

describe("CSP par route : images distantes de la section lists", () => {
  it.each(LISTS_ROUTES)(
    "%s : img-src ajoute https: aux sources de base",
    async (path) => {
      expect(directives(await csp(path)).get("img-src")).toEqual([
        "'self'",
        "blob:",
        "data:",
        "https:",
      ]);
    },
  );

  it.each(NO_HTTPS_ROUTES)("%s : aucun https: dans img-src", async (path) => {
    const policy = await csp(path);

    expect(directives(policy).get("img-src")!.join(" ")).not.toMatch(HTTPS_IMG);
    expect(policy).not.toMatch(/\bhttps:(\s|;|$)/);
  });

  it.each(LISTS_ROUTES)(
    "%s : la CSP est celle d'une page ordinaire plus Ably et https:, octet pour octet",
    async (path) => {
      const options = { nonce: "N", isDevelopment: false };
      expect(normalized(await csp(path))).toBe(
        normalized(
          contentSecurityPolicy({
            ...options,
            realtime: true,
            remoteImages: true,
          }),
        ),
      );
    },
  );

  it("le nonce de la section lists est posé, différent à chaque requête, sans unsafe-inline", async () => {
    const policy = await csp("/lists/wishlist");
    const map = directives(policy);

    expect(map.get("script-src")).toContain(`'nonce-${nonceOf(policy)}'`);
    expect(map.get("script-src")).not.toContain("'unsafe-inline'");
    expect(map.get("style-src")).not.toContain("'unsafe-inline'");
    expect(nonceOf(await csp("/lists/wishlist"))).not.toBe(
      nonceOf(await csp("/lists/wishlist")),
    );
  });

  it("l'option remoteImages est sans effet sur la page invitée", () => {
    const policy = contentSecurityPolicy({
      nonce: "N",
      isDevelopment: false,
      guestPage: true,
      remoteImages: true,
    });

    expect(directives(policy).get("img-src")).toEqual(["'self'"]);
  });
});

describe("isWishlistPath", () => {
  it.each(WISHLIST_ROUTES)("%s : oui", (path) => {
    expect(isWishlistPath(path)).toBe(true);
  });
  it.each(NO_HTTPS_ROUTES)("%s : non", (path) => {
    expect(isWishlistPath(path)).toBe(false);
  });
  it.each([
    "/lists/wishlist/../shopping",
    "/lists/wishlist/./x",
    "/lists/wishlist/.",
    "/lists/wishlist/..",
    // Un `\\` brut ne parvient jamais au proxy (l'analyseur d'URL le convertit en `/`) : refusé quand même.
    "/lists/wishlist\\x",
    "/lists/wishlist//x",
    "/lists/wishlist/x//",
    "",
    "lists/wishlist",
  ])("%s : non (chemin non canonique)", (path) => {
    expect(isWishlistPath(path)).toBe(false);
  });
});

describe("Referrer-Policy de la section lists", () => {
  async function referrerPolicy(path: string) {
    const response = await proxy(new NextRequest(new URL(ORIGIN + path)));
    return response.headers.get("referrer-policy");
  }

  // same-origin et non no-referrer : une Server Action de la Wishlist doit envoyer son Referer au serveur, qui en tire
  // le `next` du renvoi vers /login (QA-1, redirectToLogin). Aucun Referer ne part vers un tiers.
  it.each(LISTS_ROUTES)("%s : same-origin", async (path) => {
    expect(await referrerPolicy(path)).toBe("same-origin");
  });

  it.each(NO_HTTPS_ROUTES.filter((path) => !path.startsWith("/l/")))(
    "%s : le proxy ne pose pas de Referrer-Policy (en-tête commun conservé)",
    async (path) => {
      expect(await referrerPolicy(path)).toBeNull();
    },
  );

  it("/l/<jeton> : en-têtes invités inchangés", async () => {
    expect(await referrerPolicy(`/l/${TOKEN}`)).toBe("no-referrer");
    const response = await proxy(
      new NextRequest(new URL(`${ORIGIN}/l/${TOKEN}`)),
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });
});
