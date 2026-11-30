// @vitest-environment node
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DatabaseError } from "./database-error";

// BRAIN-51 point 6 : un ROLLBACK en échec sur une connexion morte ne remplace pas l'erreur d'origine
// et ne laisse sortir aucune erreur brute du pilote (elle porte son client : hôte, mot de passe).

const SECRET = "postgres://u:motdepasse-secret@ep-secret-host.example/db";
const query = vi.hoisted(() => vi.fn());
const release = vi.hoisted(() => vi.fn());
const evictIdle = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("./migration-env", () => ({
  getMigrationEnv: () => ({ DATABASE_URL: "postgres://x" }),
}));
vi.mock("./pool", () => ({
  createPool: () => ({
    connect: async () => ({ query, release }),
    evictIdle,
    end: async () => undefined,
  }),
}));

import { endAdminPool, withAdminTx } from "./admin";

/** Erreur brute du pilote : message et propriété `client` portent le secret. */
const raw = (code?: string) =>
  Object.assign(new Error(`échec ${SECRET}`), { client: SECRET, code });

let log: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  query.mockReset();
  release.mockReset();
  log = [
    vi.spyOn(console, "error").mockImplementation(() => {}),
    vi.spyOn(console, "warn").mockImplementation(() => {}),
  ];
});
afterEach(async () => {
  await endAdminPool();
  vi.restoreAllMocks();
});

describe("withAdminTx : ROLLBACK en échec", () => {
  it("relance l'erreur de fn, pas celle du ROLLBACK, et rend la connexion avec release(true)", async () => {
    const original = new Error("échec de fn");
    query
      .mockResolvedValueOnce({ rows: [], fields: [] }) // BEGIN
      .mockRejectedValueOnce(raw("XX000")); // ROLLBACK
    const error = await withAdminTx(async () => {
      throw original;
    }).catch((e: unknown) => e);
    expect(error).toBe(original);
    expect(release).toHaveBeenCalledWith(true);
    expect(JSON.stringify(log.map((l) => l.mock.calls))).not.toContain(
      "secret",
    );
  });

  it("échec hors de fn (COMMIT puis ROLLBACK en échec) : DatabaseError masquée, SQLSTATE seul", async () => {
    query
      .mockResolvedValueOnce({ rows: [], fields: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [], fields: [] }) // select 1
      .mockRejectedValueOnce(raw("08006")) // COMMIT
      .mockRejectedValueOnce(raw("XX000")); // ROLLBACK
    const error = await withAdminTx((tx) => tx.execute(sql`select 1`)).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DatabaseError);
    expect(String(error) + JSON.stringify(error)).not.toContain("secret");
    expect((error as { client?: unknown }).client).toBeUndefined();
    expect(release).toHaveBeenCalledWith(true);
  });

  it("perte au BEGIN : rejouée une fois (comportement inchangé), puis DatabaseError sans secret", async () => {
    query.mockRejectedValue(
      Object.assign(new Error("Connection terminated unexpectedly"), {
        client: SECRET,
      }),
    );
    const fn = vi.fn(async () => "x");
    const error = await withAdminTx(fn).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DatabaseError);
    expect(fn).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(2);
    expect(String(error) + JSON.stringify(error)).not.toContain("secret");
  });
});
