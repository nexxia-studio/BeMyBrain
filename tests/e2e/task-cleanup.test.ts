// @vitest-environment node
import type { Page } from "@playwright/test";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  cleanupEnv,
  requireE2eAccount,
  sessionToken,
} from "../../e2e/task-cleanup";

// Ménage des e2e en base (BRAIN-125), partie sans base : gardes avant connexion, jeton, compte.
// Toutes les valeurs sont fausses.

const AUTH = "https://auth.example.test/neondb/auth";
const PASSWORD = "mot-de-passe-factice";
const BRANCH = "ep-cool-leaf-123456";
const PRODUCTION = "ep-autumn-cloud-123456";

const dbUrl = (endpoint: string, user = "app_backend", query = "") =>
  `postgresql://${user}:${PASSWORD}@${endpoint}.eu.example.test/neondb${query}`;

const source = (over: Record<string, string | undefined> = {}) => ({
  DATABASE_AUTHENTICATED_URL: dbUrl(BRANCH),
  NEON_AUTH_BASE_URL: AUTH,
  NEON_AUTH_JWKS_URL: `${AUTH}/.well-known/jwks.json`,
  NEON_AUTH_ISSUER: "https://auth.example.test",
  NEON_AUTH_AUDIENCE: "https://auth.example.test",
  // Obligatoire hors CI : un autre endpoint que la branche visée.
  NEON_PRODUCTION_HOST: "ep-quiet-hill-654321.eu.example.test",
  ...over,
});

/** Message de l'erreur levée, ou échec du test si rien n'est levé. */
async function refusal(act: () => unknown): Promise<Error> {
  try {
    await act();
  } catch (error) {
    return error as Error;
  }
  throw new Error("Aucun refus.");
}

function expectNothingSecret(error: Error, ...others: string[]) {
  const said = `${error.message} ${String(error.cause ?? "")}`;
  for (const secret of [PASSWORD, "ep-", "example.test", ...others]) {
    expect(said).not.toContain(secret);
  }
}

describe("gardes avant toute connexion", () => {
  it("accepte une branche qui n'est pas la production, avec le rôle app_backend", () => {
    expect(cleanupEnv(source()).DATABASE_AUTHENTICATED_URL).toBe(dbUrl(BRANCH));
  });

  it.each([
    ["en local", {}],
    ["sous GitHub Actions", { GITHUB_ACTIONS: "true" }],
    ["avec NODE_ENV=production", { NODE_ENV: "production" }],
  ])("refuse l'endpoint de production %s", async (_, extra) => {
    for (const endpoint of [PRODUCTION, `${PRODUCTION}-pooler`]) {
      const env = source({
        ...extra,
        DATABASE_AUTHENTICATED_URL: dbUrl(endpoint),
      });

      const error = await refusal(() => cleanupEnv(env));

      expect(error.message).toContain("production");
      expectNothingSecret(error);
    }
  });

  it("refuse l'endpoint nommé par NEON_PRODUCTION_HOST, même sur la CI et en production", async () => {
    const env = source({
      GITHUB_ACTIONS: "true",
      NODE_ENV: "production",
      NEON_PRODUCTION_HOST: `${BRANCH}.autre.example.test`,
      DATABASE_AUTHENTICATED_URL: dbUrl(`${BRANCH}-pooler`),
    });

    const error = await refusal(() => cleanupEnv(env));

    expect(error.message).toContain("NEON_PRODUCTION_HOST");
    expectNothingSecret(error);
  });

  it("accepte les paramètres des URL Neon, sslmode et channel_binding", () => {
    const url = dbUrl(
      BRANCH,
      "app_backend",
      "?sslmode=require&channel_binding=require",
    );

    const env = cleanupEnv(source({ DATABASE_AUTHENTICATED_URL: url }));

    expect(env.DATABASE_AUTHENTICATED_URL).toBe(url);
  });

  // new URL ne décode pas l'hôte d'une URL postgresql:, le pilote si.
  it.each([
    "%65p-autumn-cloud-123456",
    "ep%2Dautumn-cloud-123456",
    "\uff45p-autumn-cloud-123456",
  ])("refuse un hôte encodé (%s)", async (endpoint) => {
    const env = source({
      GITHUB_ACTIONS: "true",
      DATABASE_AUTHENTICATED_URL: dbUrl(endpoint),
    });

    const error = await refusal(() => cleanupEnv(env));

    expect(error.message).toContain("DATABASE_AUTHENTICATED_URL");
    expectNothingSecret(error, "autumn");
  });

  it.each([
    ["en local", {}],
    ["avec NODE_ENV=production", { NODE_ENV: "production" }],
  ])("refuse sans NEON_PRODUCTION_HOST %s", async (_, extra) => {
    const env = source({ ...extra, NEON_PRODUCTION_HOST: undefined });

    const error = await refusal(() => cleanupEnv(env));

    expect(error.message).toContain("NEON_PRODUCTION_HOST");
    expectNothingSecret(error);
  });

  it("admet l'absence de NEON_PRODUCTION_HOST sous GitHub Actions", () => {
    const env = source({
      GITHUB_ACTIONS: "true",
      NEON_PRODUCTION_HOST: undefined,
    });

    expect(() => cleanupEnv(env)).not.toThrow();
  });

  it.each([
    ["le propriétaire", dbUrl(BRANCH, "neondb_owner")],
    ["un rôle glissé par ?user=", dbUrl(BRANCH, "app_backend", "?user=owner")],
    ["un hôte glissé par ?host=", dbUrl(BRANCH, "app_backend", "?host=x")],
    ["des ?options=", dbUrl(BRANCH, "app_backend", "?options=x")],
    [
      "un paramètre inconnu",
      dbUrl(BRANCH, "app_backend", "?sslmode=require&x=1"),
    ],
  ])("refuse %s", async (_, url) => {
    const env = source({ DATABASE_AUTHENTICATED_URL: url });

    const error = await refusal(() => cleanupEnv(env));

    expect(error.message).toContain("DATABASE_AUTHENTICATED_URL");
    expectNothingSecret(error, "owner");
  });

  it("refuse un environnement incomplet", async () => {
    const env = source({ DATABASE_AUTHENTICATED_URL: undefined });

    const error = await refusal(() => cleanupEnv(env));

    expect(error.message).toContain("DATABASE_AUTHENTICATED_URL");
    expectNothingSecret(error);
  });
});

const SESSION = "jeton-de-session-factice";

/** Page réduite à ce que le ménage lit : les cookies du contexte. */
const pageWith = (cookies: { name: string; value: string }[]) =>
  ({ context: () => ({ cookies: async () => cookies }) }) as unknown as Page;

const signedIn = pageWith([
  { name: "__Secure-neon-auth.session_token", value: SESSION },
  { name: "__Secure-neon-auth.local.session_data", value: "donnees" },
  { name: "bmb_side", value: "pro" },
]);

describe("jeton de la session du navigateur", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("demande le jeton à Neon Auth avec les seuls cookies d'auth", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ token: "jwt" }),
    );
    vi.stubGlobal("fetch", fetch);

    const token = await sessionToken(signedIn, `${AUTH}/`);

    expect(token).toBe("jwt");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`${AUTH}/token`);
    expect(init?.headers).toEqual({
      Cookie: `__Secure-neon-auth.session_token=${SESSION}; __Secure-neon-auth.local.session_data=donnees`,
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuse sans appel réseau quand le navigateur n'a pas de session", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    const error = await refusal(() => sessionToken(pageWith([]), AUTH));

    expect(error.message).toContain("session");
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["une réponse refusée", async () => new Response(SESSION, { status: 401 })],
    ["un réseau en panne", async () => Promise.reject(new Error(AUTH))],
    ["un corps illisible", async () => new Response(SESSION)],
    ["un corps sans jeton", async () => Response.json({ autre: SESSION })],
  ])("échoue sans rien citer sur %s", async (_, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));

    const error = await refusal(() => sessionToken(signedIn, AUTH));

    expect(error.message).toContain("Jeton");
    expect(error.cause).toBeUndefined();
    expectNothingSecret(error, SESSION);
  });
});

describe("compte e2e seulement", () => {
  const claims = (email?: string) => ({
    sub: "11111111-1111-4111-8111-111111111111",
    ...(email !== undefined && { email }),
  });
  const verifyAs = (email?: string) => async () => claims(email);

  it("laisse passer le compte e2e, sans comparer la casse", async () => {
    const verify = requireE2eAccount(
      verifyAs("E2E@example.test"),
      "e2e@Example.test",
    );

    await expect(verify("jwt")).resolves.toEqual(claims("E2E@example.test"));
  });

  it.each([
    ["un autre compte", "antoine@example.test", "e2e@example.test"],
    ["un jeton sans e-mail", undefined, "e2e@example.test"],
    ["E2E_USER_EMAIL absente", "e2e@example.test", undefined],
    ["E2E_USER_EMAIL vide", "", ""],
  ])("refuse %s", async (_, email, expected) => {
    const verify = requireE2eAccount(verifyAs(email), expected);

    const error = await refusal(() => verify("jwt"));

    expect(error.message).toContain("E2E_USER_EMAIL");
    expectNothingSecret(error, "@");
  });
});
