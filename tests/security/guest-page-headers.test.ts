// @vitest-environment node
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readdirSync } from "node:fs";
import { join } from "node:path";

import nextConfig from "../../next.config";
import { PUBLIC_ROUTES } from "../../src/lib/auth/routes";
import proxy from "../../src/proxy";

const ORIGIN = "http://localhost:3000";
const TOKEN = "Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmF";
const GUEST_PATH = `/l/${TOKEN}`;

function request(
  path: string,
  init: { method?: string; headers?: HeadersInit } = {},
) {
  return new NextRequest(new URL(path, ORIGIN), init);
}

function directive(csp: string, name: string): string[] {
  const found = csp
    .split(";")
    .map((part) => part.trim().split(/\s+/))
    .find(([key]) => key === name);
  return found ? found.slice(1) : [];
}

beforeEach(() => {
  vi.stubEnv("NEON_AUTH_BASE_URL", "https://auth.example.test/neondb/auth");
  vi.stubEnv("NEON_AUTH_COOKIE_SECRET", "s".repeat(32));
  // Aucune requête sortante : le middleware de Neon Auth ne doit même pas être appelé sur /l/*.
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("requête sortante");
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("page invitée /l/*, en-têtes du proxy", () => {
  it("noindex en en-tête", async () => {
    const response = await proxy(request(GUEST_PATH));

    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("Referrer-Policy: no-referrer", async () => {
    const response = await proxy(request(GUEST_PATH));

    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("Cache-Control: no-store", async () => {
    const response = await proxy(request(GUEST_PATH));

    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("sans compte : ni redirection vers /login ni appel au middleware, pages comme Server Actions", async () => {
    const page = await proxy(request(GUEST_PATH));
    const action = await proxy(
      request(GUEST_PATH, {
        method: "POST",
        headers: { "next-action": "abc", "content-type": "text/plain" },
      }),
    );

    for (const response of [page, action]) {
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.headers.get("location")).toBeNull();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("la 404 d'un jeton mal formé passe aussi sans session, avec les mêmes en-têtes", async () => {
    const response = await proxy(request("/l/n-importe-quoi"));

    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it.each([`/l/${TOKEN}/`, "/l/x"])(
    "%s : une seule étape après /l, en-têtes de la page invitée",
    async (path) => {
      const response = await proxy(request(path));

      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    },
  );

  it.each(["/l", "/l/", "/l/x/y", "/lx", "/lists/shopping"])(
    "%s n'est pas une page invitée : ni en-têtes invité ni passage sans session",
    async (path) => {
      let response: Response | undefined;
      try {
        response = await proxy(request(path));
      } catch (error) {
        // Le middleware de Neon Auth tente sa requête sortante (simulée en échec) : il a bien été appelé.
        expect(String(error)).toContain("requête sortante");
      }

      expect(response?.headers.get("x-robots-tag") ?? null).toBeNull();
      expect(response?.headers.get("referrer-policy") ?? null).not.toBe(
        "no-referrer",
      );
    },
  );

  it("src/app/l/ ne contient que [token]/ : aucune autre route sous /l", () => {
    expect(readdirSync(join(process.cwd(), "src/app/l"))).toEqual(["[token]"]);
    const sub = readdirSync(join(process.cwd(), "src/app/l/[token]"), {
      withFileTypes: true,
    });
    expect(sub.filter((entry) => entry.isDirectory())).toEqual([]);
  });

  it("CSP de la route sans unsafe-inline et sans https: en img-src, nonce en place", async () => {
    const response = await proxy(request(GUEST_PATH));
    const csp = response.headers.get("content-security-policy")!;

    expect(directive(csp, "script-src")).not.toContain("'unsafe-inline'");
    expect(directive(csp, "script-src")).toEqual(
      expect.arrayContaining([expect.stringMatching(/^'nonce-/)]),
    );
    expect(directive(csp, "style-src")).not.toContain("'unsafe-inline'");
    expect(directive(csp, "img-src")).toEqual(["'self'"]);
    // https: générique interdit ; les origines Ably (https://main…) de connect-src sont voulues (tâche 32).
    expect(csp).not.toMatch(/\bhttps:(\s|;|$)/);
  });

  it("aucune ressource externe : hors connect-src, la CSP n'ouvre aucune origine ; connect-src n'ouvre qu'Ably", async () => {
    const csp = (await proxy(request(GUEST_PATH))).headers.get(
      "content-security-policy",
    )!;

    for (const name of [
      "default-src",
      "script-src",
      "style-src",
      "img-src",
      "font-src",
      "connect-src",
    ])
      for (const source of directive(csp, name))
        expect(source).not.toMatch(
          name === "connect-src"
            ? /^(?!((https|wss):\/\/main\.[a-z.-]*ably[a-z.-]*|https:\/\/internet-up\.ably-realtime\.com)$)(https?:|wss?:|\*)/
            : /^(https?:|wss?:|\*)/,
        );
    expect(directive(csp, "frame-ancestors")).toEqual(["'none'"]);
  });

  it("les autres routes gardent leurs en-têtes et leur CSP (img-src data:/blob:)", async () => {
    const response = await proxy(request("/login"));

    expect(response.headers.get("x-robots-tag")).toBeNull();
    expect(response.headers.get("cache-control")).toBeNull();
    expect(
      directive(response.headers.get("content-security-policy")!, "img-src"),
    ).toEqual(["'self'", "blob:", "data:"]);
  });

  it.each(["/lists/shopping", "/lists", "/lx"])(
    "%s ne tombe pas dans le préfixe /l : même traitement qu'avant (login), sans en-têtes invités",
    async (path) => {
      const response = await proxy(request(path));

      // Redirigé vers /login par le middleware de Neon Auth (aucune session), pas de passage direct.
      expect(response.headers.get("x-middleware-next")).not.toBe("1");
      expect(response.headers.get("location")).toContain("/login");
      expect(response.headers.get("x-robots-tag")).toBeNull();
      expect(response.headers.get("cache-control")).toBeNull();
      expect(
        directive(response.headers.get("content-security-policy")!, "img-src"),
      ).toContain("data:");
    },
  );

  it("/l est déclarée route publique", () => {
    expect(PUBLIC_ROUTES).toContain("/l");
  });
});

describe("page invitée /l/*, en-têtes de next.config", () => {
  async function headersOf(path: string) {
    const response = await unstable_getResponseFromNextConfig({
      url: `https://app.example.test${path}`,
      nextConfig,
    });
    return response.headers;
  }

  it("la règle de la route l'emporte sur la règle commune (Referrer-Policy)", async () => {
    const headers = await headersOf(GUEST_PATH);

    expect(headers.get("referrer-policy")).toBe("no-referrer");
    expect(headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(headers.get("cache-control")).toBe("no-store");
    // Les en-têtes communs restent.
    expect(headers.get("x-frame-options")).toBe("DENY");
  });

  it.each(["/lists/shopping", "/lists", "/lx"])(
    "la règle /l/:path* ne s'applique pas à %s",
    async (path) => {
      const headers = await headersOf(path);

      expect(headers.get("referrer-policy")).toBe(
        "strict-origin-when-cross-origin",
      );
      expect(headers.get("x-robots-tag")).toBeNull();
      expect(headers.get("cache-control")).toBeNull();
    },
  );

  it("le reste de l'app garde strict-origin-when-cross-origin", async () => {
    const headers = await headersOf("/login");

    expect(headers.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headers.get("x-robots-tag")).toBeNull();
  });
});
