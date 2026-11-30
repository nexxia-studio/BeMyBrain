// @vitest-environment node
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import { CONNECTION_TIMEOUT_MS, createPool, type PoolRole } from "./pool";

// BRAIN-51 : rôle en union fermée (jamais une chaîne libre dans le journal), délai de connexion borné.
const URL = "postgres://u:motdepasse-secret@ep-secret-host.example/db";

afterEach(() => vi.restoreAllMocks());

describe("createPool", () => {
  it("pose un délai de connexion de 10 s", async () => {
    const pool = createPool(URL, "app_backend");
    expect(CONNECTION_TIMEOUT_MS).toBe(10_000);
    expect(
      (pool as unknown as { options: { connectionTimeoutMillis?: number } })
        .options.connectionTimeoutMillis,
    ).toBe(CONNECTION_TIMEOUT_MS);
    await pool.end();
  });

  it("type le rôle en union fermée (une chaîne libre est refusée à la compilation)", () => {
    expectTypeOf(createPool).parameter(1).toEqualTypeOf<PoolRole>();
    expectTypeOf<"libre">().not.toExtend<PoolRole>();
  });

  it("journalise un nom de rôle fixe, sans l'erreur du pilote", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const pool = createPool(URL, "propriétaire");
    const client = new (await import("node:events")).EventEmitter();
    pool.emit("connect", client);
    client.emit("error", Object.assign(new Error(URL), { client: URL }));
    expect(logged).toHaveBeenCalledWith(
      "Erreur sur une connexion du pool propriétaire.",
    );
    expect(JSON.stringify(logged.mock.calls)).not.toContain("secret");
    await pool.end();
  });
});
