// @vitest-environment node
import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Referrer-Policy EFFECTIVE de la section /lists/*, sur la vraie build (`next start`) : next.config.ts pose
// `strict-origin-when-cross-origin` sur toutes les routes, src/proxy.ts pose `same-origin` sur toute la section
// listes (Courses, Wishlist, Bucket : une seule CSP et une seule politique, ADR-011 amendé le 2026-12-02) ; seul
// un vrai serveur dit laquelle des deux règles l'emporte (les tests purs de tests/security/ vérifient chaque
// source séparément).
//
// Emplacement : tests/build/, car c'est le seul endroit exécuté par la CI actuelle (job « Qualité » : `pnpm build`
// puis `vitest.build.config.mts`) sans base ni e2e (aucun e2e n'est lancé en CI). Une requête sans session reçoit
// la redirection vers /login du proxy : l'en-tête testé est celui de cette réponse, posé par le même code que
// pour la page rendue (`response.headers.set` en fin de proxy), puis fusionné avec la règle de next.config.ts.
// Le serveur démarre avec de fausses variables d'authentification (aucun appel réseau sans cookie de session) :
// aucun secret ni service réel. Rejouable en CI et en local sans migration, après `pnpm build`.
//
// Hors de ce test (non rejouable sans compte) : l'attribut `referrerpolicy="no-referrer"` des images, rendu par
// WishlistImage, est verrouillé par le test du composant et par l'e2e e2e/listes-envies.spec.ts (« aucun Referer »,
// avec témoin `unsafe-url`).

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

let server: ChildProcess | undefined;
let origin = "";

beforeAll(async () => {
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-p", String(port)],
    {
      // Environnement minimal : ni .env réel hérité du shell, ni URL de base.
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: "production",
        NEON_AUTH_BASE_URL: "https://auth.example.test/neondb/auth",
        NEON_AUTH_COOKIE_SECRET: "x".repeat(48),
      },
      stdio: "ignore",
    },
  );
  const deadline = Date.now() + 40_000;
  for (;;) {
    try {
      await fetch(`${origin}/login`, { redirect: "manual" });
      return;
    } catch {
      if (Date.now() > deadline) throw new Error("next start ne démarre pas");
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}, 60_000);

afterAll(() => {
  server?.kill();
});

async function referrerPolicy(path: string) {
  const response = await fetch(`${origin}${path}`, { redirect: "manual" });
  return response.headers.get("referrer-policy");
}

describe("Referrer-Policy effective de la section listes (next start)", () => {
  it.each([
    "/lists/wishlist",
    "/lists/wishlist/anything",
    "/lists/shopping",
    "/lists/bucket",
  ])(
    "%s : same-origin (la règle du proxy l'emporte sur la règle commune)",
    async (path) => {
      expect(await referrerPolicy(path)).toBe("same-origin");
    },
  );

  it("une route hors de la section garde l'en-tête commun (témoin)", async () => {
    expect(await referrerPolicy("/dashboard")).toBe(
      "strict-origin-when-cross-origin",
    );
  });
});
