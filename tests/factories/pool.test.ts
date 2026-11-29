import { EventEmitter } from "node:events";

import { describe, expect, it, vi } from "vitest";

import { createTestPool, TaggedDbError, tagQueryErrors } from "./pool";

const SECRET = "postgres://user:motdepasse-secret@ep-secret-host.example/db";

describe("createTestPool", () => {
  it("une erreur sur le pool ou sur une connexion ne lève rien et ne fuit pas de secret", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const pool = createTestPool("postgres://u:p@localhost.invalid/db");
    const client = new EventEmitter();
    const fail = Object.assign(new Error(SECRET), { client: SECRET });
    expect(() => pool.emit("error", fail, client)).not.toThrow();
    pool.emit("connect", client);
    expect(() => client.emit("error", fail)).not.toThrow();
    const out = JSON.stringify(logged.mock.calls);
    expect(out).not.toContain("secret");
    expect(logged).toHaveBeenCalledTimes(2);
    logged.mockRestore();
  });
});

describe("tagQueryErrors", () => {
  it("remplace l'erreur brute par son SQLSTATE, sans client ni hôte", async () => {
    const raw = Object.assign(new Error(SECRET), {
      code: "23505",
      client: SECRET,
    });
    const pool = {
      query: vi.fn().mockRejectedValue(raw),
    } as unknown as Parameters<typeof tagQueryErrors>[0];
    const wrapped = tagQueryErrors(pool);
    const error = await wrapped.query("select 1").then(
      () => null,
      (e: unknown) => e,
    );
    expect(error instanceof TaggedDbError).toBe(true);
    expect((error as TaggedDbError).code).toBe("23505");
    expect(JSON.stringify(error) + String(error)).not.toContain("secret");
    expect(Object.keys(error as object)).not.toContain("client");
  });

  it("laisse passer un résultat", async () => {
    const pool = {
      query: vi.fn().mockResolvedValue({ rows: [1] }),
    } as unknown as Parameters<typeof tagQueryErrors>[0];
    expect(await tagQueryErrors(pool).query("select 1")).toEqual({ rows: [1] });
  });
});
