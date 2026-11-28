import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Pool factice : aucune base, aucune connexion. Les requêtes émises sont inspectées.
const query = vi.fn();
const createPool = vi.fn<(url: string, role: string) => unknown>(() => ({
  query,
}));
vi.mock("./pool", () => ({ createPool }));

const FAKE_URL = "postgresql://app_guest:secret-pw@ep-fake-1.example.test/db";
const HASH = "a".repeat(64);
const ITEM = "00000000-0000-4000-8000-000000000001";

async function load() {
  vi.resetModules();
  return import("./guest-db");
}

function pgError(code: string) {
  return Object.assign(new Error(`boom ${FAKE_URL}`), {
    code,
    client: { connectionParameters: { password: "secret-pw" } },
  });
}

beforeEach(() => {
  query.mockReset();
  createPool.mockClear();
  vi.stubEnv("DATABASE_GUEST_URL", FAKE_URL);
  // Neutres par défaut : l'environnement local de l'exécutant ne doit pas déclencher les garde-fous d'hôte.
  vi.stubEnv("DATABASE_AUTHENTICATED_URL", "");
  vi.stubEnv("NEON_PRODUCTION_HOST", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("guest-db : variable absente (production avant la pose de la variable)", () => {
  beforeEach(() => vi.stubEnv("DATABASE_GUEST_URL", ""));

  it("importer env.ts et guest-db.ts sans la variable ne crée aucun pool", async () => {
    vi.unstubAllEnvs();
    delete process.env.DATABASE_GUEST_URL;
    await import("@/env");
    await load();
    expect(createPool).not.toHaveBeenCalled();
  });

  it("l'environnement de l'app et l'accès app_backend se chargent sans la variable", async () => {
    delete process.env.DATABASE_GUEST_URL;
    vi.resetModules();
    const { parseAppEnv } = await import("@/env");
    const origin = "https://auth.example.test";
    const env = parseAppEnv({
      DATABASE_AUTHENTICATED_URL: "postgresql://app_backend@h.example.test/db",
      NEON_AUTH_BASE_URL: origin,
      NEON_AUTH_JWKS_URL: `${origin}/jwks`,
      NEON_AUTH_ISSUER: origin,
      NEON_AUTH_AUDIENCE: origin,
    });
    expect(env.NEON_AUTH_BASE_URL).toBe(origin);
    await expect(import("./client")).resolves.toHaveProperty("withUserDb");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("seul l'usage du pool invité échoue, en erreur typée « indisponible » sans valeur", async () => {
    delete process.env.DATABASE_GUEST_URL;
    const { guestReadList, GuestDbError } = await load();
    const error = await guestReadList(HASH).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GuestDbError);
    expect((error as InstanceType<typeof GuestDbError>).kind).toBe(
      "unavailable",
    );
    expect((error as Error).message).not.toMatch(/DATABASE|postgres|ep-/i);
    expect((error as Error).cause).toBeUndefined();
    expect(createPool).not.toHaveBeenCalled();
  });

  it.each(["", "pas une url secret-pw"])(
    "la valeur %j donne la même erreur, sans citer la valeur",
    async (value) => {
      process.env.DATABASE_GUEST_URL = value;
      const { guestReadOverrides } = await load();
      const error = (await guestReadOverrides(HASH).catch(
        (e: unknown) => e,
      )) as Error & { kind?: string };
      expect(error.kind).toBe("unavailable");
      expect(error.message).not.toContain("secret-pw");
      expect(createPool).not.toHaveBeenCalled();
    },
  );
});

describe("guest-db : garde-fous d'hôte (comme DATABASE_AUTHENTICATED_URL)", () => {
  it.each(["host", "hostaddr", "port"])(
    "une URL invitée portant ?%s= est refusée, sans citer la valeur",
    async (param) => {
      vi.stubEnv(
        "DATABASE_GUEST_URL",
        `${FAKE_URL}?${param}=ep-prod.example.test`,
      );
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("VERCEL", "");
      vi.stubEnv("NEON_PRODUCTION_HOST", "ep-prod.example.test");
      vi.stubEnv(
        "DATABASE_AUTHENTICATED_URL",
        "postgresql://app_backend@ep-fake-1.example.test/db",
      );
      const { guestReadList } = await load();
      const error = (await guestReadList(HASH).catch(
        (e: unknown) => e,
      )) as Error & { kind?: string };
      expect(error.kind).toBe("unavailable");
      expect(`${error.message} ${JSON.stringify(error)}`).not.toMatch(
        /secret-pw|ep-/,
      );
      expect(createPool).not.toHaveBeenCalled();
    },
  );

  it("une URL dont l'utilisateur n'est pas app_guest est refusée", async () => {
    vi.stubEnv(
      "DATABASE_GUEST_URL",
      "postgresql://app_backend:secret-pw@ep-fake-1.example.test/db",
    );
    const { guestReadList } = await load();
    await expect(guestReadList(HASH)).rejects.toMatchObject({
      kind: "unavailable",
    });
    expect(createPool).not.toHaveBeenCalled();
  });

  it("une URL invitée sur l'hôte de production en local est refusée, sans valeur", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("NEON_PRODUCTION_HOST", "ep-fake-1.example.test");
    const { guestReadList } = await load();
    const error = (await guestReadList(HASH).catch(
      (e: unknown) => e,
    )) as Error & { kind?: string };
    expect(error.kind).toBe("unavailable");
    expect(`${error.message} ${JSON.stringify(error)}`).not.toMatch(
      /secret-pw|ep-fake|postgres/,
    );
    expect(createPool).not.toHaveBeenCalled();
  });

  it("une URL invitée sur un autre hôte que DATABASE_AUTHENTICATED_URL est refusée", async () => {
    vi.stubEnv(
      "DATABASE_AUTHENTICATED_URL",
      "postgresql://app_backend@ep-other-2.example.test/db",
    );
    const { guestReadList } = await load();
    await expect(guestReadList(HASH)).rejects.toMatchObject({
      kind: "unavailable",
    });
    expect(createPool).not.toHaveBeenCalled();
  });

  it("le même hôte (pooler ou non) que DATABASE_AUTHENTICATED_URL est accepté", async () => {
    vi.stubEnv(
      "DATABASE_AUTHENTICATED_URL",
      "postgresql://app_backend@ep-fake-1-pooler.example.test/db",
    );
    query.mockResolvedValue({ rows: [{ result: {} }] });
    const { guestReadList } = await load();
    await guestReadList(HASH);
    expect(createPool).toHaveBeenCalledTimes(1);
  });
});

describe("guest-db : pool", () => {
  it("le pool passe par createPool, créé à la première utilisation, une seule fois", async () => {
    query.mockResolvedValue({ rows: [{ result: {} }] });
    const { guestReadList } = await load();
    expect(createPool).not.toHaveBeenCalled();
    await guestReadList(HASH);
    await guestReadList(HASH);
    expect(createPool).toHaveBeenCalledTimes(1);
    expect(createPool).toHaveBeenCalledWith(FAKE_URL, "app_guest");
  });

  it("createPool est appelé avec app_guest ; l'écouteur permanent est couvert par le test de pool.ts", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/db/guest-db.ts", "utf8");
    expect(source).not.toMatch(/new\s+Pool\b/);
    expect(source).not.toMatch(/from "@neondatabase/);
  });
});

describe("guest-db : requêtes émises", () => {
  it("n'appelle que des fonctions guest.*, paramétrées", async () => {
    query.mockResolvedValue({ rows: [{ result: {} }] });
    const g = await load();
    await g.guestReadList(HASH);
    await g.guestReadOverrides(HASH);
    await g.guestAddItem(HASH, "lait'; DROP TABLE x;--", "dairy");
    await g.guestSetChecked(HASH, ITEM, true);

    const calls = query.mock.calls as [string, unknown[]][];
    expect(calls.map(([text]) => text)).toEqual([
      "SELECT guest.read_list($1) AS result",
      "SELECT guest.read_overrides($1) AS result",
      "SELECT guest.add_item($1, $2, $3) AS result",
      "SELECT guest.set_checked($1, $2, $3) AS result",
    ]);
    expect(calls[0][1]).toEqual([HASH]);
    expect(calls[2][1]).toEqual([HASH, "lait'; DROP TABLE x;--", "dairy"]);
    expect(calls[3][1]).toEqual([HASH, ITEM, true]);
    for (const [text] of calls) expect(text).toMatch(/^SELECT guest\.\w+\(/);
  });

  it("n'exporte aucune fonction de SQL libre", async () => {
    const g = await load();
    expect(Object.keys(g).sort()).toEqual([
      "GuestDbError",
      "guestAddItem",
      "guestReadList",
      "guestReadOverrides",
      "guestSetChecked",
    ]);
  });
});

describe("guest-db : traduction des erreurs", () => {
  const cases: [string, string][] = [
    ["GL001", "invalid-link"],
    ["GL002", "label-too-long"],
    ["GL003", "list-full"],
    ["GL004", "rate-limited"],
    ["GL005", "invalid-input"],
    ["GL006", "item-not-found"],
    ["GL007", "isolation"],
    ["55P03", "busy"],
    ["08006", "unavailable"],
    ["XX000", "unavailable"],
  ];

  it.each(cases)("%s devient %s", async (code, kind) => {
    query.mockRejectedValue(pgError(code));
    const { guestAddItem } = await load();
    const error = (await guestAddItem(HASH, "x", "dairy").catch(
      (e: unknown) => e,
    )) as Error & { kind?: string };
    expect(error.kind).toBe(kind);
  });

  it("une erreur sans SQLSTATE (réseau) devient « unavailable »", async () => {
    query.mockRejectedValue(new Error("Connection terminated unexpectedly"));
    const { guestReadList } = await load();
    await expect(guestReadList(HASH)).rejects.toMatchObject({
      kind: "unavailable",
    });
  });

  it("le message n'est jamais l'URL, l'hôte, le mot de passe ni la cause du pilote", async () => {
    for (const code of cases.map(([c]) => c)) {
      query.mockRejectedValue(pgError(code));
      const { guestSetChecked } = await load();
      const error = (await guestSetChecked(HASH, ITEM, false).catch(
        (e: unknown) => e,
      )) as Error;
      const dump = `${error.name} ${error.message} ${JSON.stringify(error)}`;
      expect(dump).not.toMatch(/secret-pw|ep-fake|postgres|boom/);
      expect(error.cause).toBeUndefined();
    }
  });

  it("garde le SQLSTATE dans sqlState, hors message et JSON ; absent pour une erreur réseau", async () => {
    query.mockRejectedValue(pgError("42501"));
    const { guestReadList } = await load();
    const error = (await guestReadList(HASH).catch(
      (e: unknown) => e,
    )) as Error & { sqlState?: string };
    expect(error.sqlState).toBe("42501");
    expect(`${error.message} ${JSON.stringify(error)}`).not.toContain("42501");

    query.mockRejectedValue(new Error("Connection terminated unexpectedly"));
    const network = (await guestReadList(HASH).catch(
      (e: unknown) => e,
    )) as Error & { sqlState?: string };
    expect(network.sqlState).toBeUndefined();
  });

  it("une ligne dont le résultat est NULL devient « unavailable »", async () => {
    query.mockResolvedValue({ rows: [{ result: null }] });
    const { guestReadList } = await load();
    await expect(guestReadList(HASH)).rejects.toMatchObject({
      kind: "unavailable",
    });
  });

  it("un résultat sans ligne devient « unavailable » sans TypeError", async () => {
    query.mockResolvedValue({ rows: [] });
    const { guestReadList, GuestDbError } = await load();
    const error = await guestReadList(HASH).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GuestDbError);
    expect(error).toMatchObject({ kind: "unavailable" });
  });

  it("renvoie le jsonb de la fonction", async () => {
    query.mockResolvedValue({ rows: [{ result: { rev: 4 } }] });
    const { guestSetChecked } = await load();
    await expect(guestSetChecked(HASH, ITEM, true)).resolves.toEqual({
      rev: 4,
    });
  });
});
