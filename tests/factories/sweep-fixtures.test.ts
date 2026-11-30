import type { Pool } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import {
  isFixtureName,
  isOlderThan,
  sweepOrphanFixtures,
} from "./sweep-fixtures";

describe("balayage des fixtures : motif de nom", () => {
  it("accepte les noms de fixture exacts", () => {
    expect(isFixtureName("test-A-1a2b3c4d")).toBe(true);
    expect(isFixtureName("test-B-00000000")).toBe(true);
  });

  it.each([
    "test-C-1a2b3c4d",
    "test-A-1a2b3c4",
    "test-A-1a2b3c4de",
    "test-A-1A2B3C4D",
    "xtest-A-1a2b3c4d",
    "test-A-1a2b3c4d-suite",
    "test-A-1a2b3c4d\n",
    "pirate",
    "",
  ])("refuse %j", (name) => {
    expect(isFixtureName(name)).toBe(false);
  });
});

describe("balayage des fixtures : ancienneté", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  const hour = 60 * 60 * 1000;

  it("garde un workspace plus récent que le seuil", () => {
    expect(isOlderThan(new Date(now.getTime() - 5 * 60_000), hour, now)).toBe(
      false,
    );
  });

  it("garde un workspace exactement au seuil", () => {
    expect(isOlderThan(new Date(now.getTime() - hour), hour, now)).toBe(false);
  });

  it("balaie un workspace plus vieux que le seuil", () => {
    expect(isOlderThan(new Date(now.getTime() - hour - 1), hour, now)).toBe(
      true,
    );
  });

  it("garde une date future ou invalide", () => {
    expect(isOlderThan(new Date(now.getTime() + hour), hour, now)).toBe(false);
    expect(isOlderThan(new Date("pas une date"), hour, now)).toBe(false);
  });
});

describe("balayage des fixtures : filtre réel en JavaScript", () => {
  const old = new Date(Date.now() - 3 * 60 * 60 * 1000);

  // Faux pool dont le pré-filtre SQL laisse passer tout : seul le filtre JS protège. Chaque requête de
  // suppression passe par un client emprunté (une transaction par workspace) ; `log` note tout, dans l'ordre.
  function fakePool(
    rows: { id: string; name: string; created_at: Date }[],
    deletedFrom: { workspaceIds: string[][] },
    options: { failOn?: (sql: string, params: unknown[]) => boolean } = {},
    log: string[] = [],
  ): Pool {
    const client = {
      query: async (sql: string, params: unknown[] = []) => {
        const head = sql.split(" ")[0];
        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
          log.push(sql);
          return { rows: [], rowCount: 0 };
        }
        if (options.failOn?.(sql, params)) throw new Error("échec simulé");
        if (sql.startsWith("delete from workspaces")) {
          deletedFrom.workspaceIds.push(params[0] as string[]);
          log.push(`${head} workspaces ${String(params[0])}`);
          return { rowCount: (params[0] as string[]).length };
        }
        log.push(`${head} ${sql.split(" ")[2]} ${String(params[0])}`);
        return { rows: [], rowCount: 0 };
      },
      release: () => log.push("release"),
    };
    return {
      query: async (sql: string) => {
        if (sql.startsWith("select")) return { rows };
        throw new Error("suppression hors transaction");
      },
      connect: async () => client,
    } as unknown as Pool;
  }

  it("ne supprime que les noms conformes et assez vieux, même si le SQL en rend d'autres", async () => {
    const seen = { workspaceIds: [] as string[][] };
    const pool = fakePool(
      [
        { id: "ok", name: "test-A-1a2b3c4d", created_at: old },
        { id: "voisin", name: "test-A-1a2b3c4d-suite", created_at: old },
        { id: "recent", name: "test-B-1a2b3c4d", created_at: new Date() },
      ],
      seen,
    );

    const count = await sweepOrphanFixtures(pool);

    expect(seen.workspaceIds).toEqual([["ok"]]);
    expect(count).toBe(1);
  });

  it("ne touche à rien quand aucune ligne ne passe le filtre", async () => {
    const seen = { workspaceIds: [] as string[][] };
    const pool = fakePool(
      [{ id: "voisin", name: "pirate", created_at: old }],
      seen,
    );

    expect(await sweepOrphanFixtures(pool)).toBe(0);
    expect(seen.workspaceIds).toEqual([]);
  });

  const two = [
    { id: "w1", name: "test-A-1a2b3c4d", created_at: old },
    { id: "w2", name: "test-B-1a2b3c4d", created_at: old },
  ];

  it("supprime chaque workspace dans sa propre transaction, connexion rendue", async () => {
    const log: string[] = [];
    const pool = fakePool(two, { workspaceIds: [] }, {}, log);

    expect(await sweepOrphanFixtures(pool)).toBe(2);

    const begins = log.filter((l) => l === "BEGIN").length;
    expect(begins).toBe(2);
    expect(log.filter((l) => l === "COMMIT")).toHaveLength(2);
    expect(log.filter((l) => l === "ROLLBACK")).toHaveLength(0);
    const firstCommit = log.indexOf("COMMIT");
    expect(log.slice(0, firstCommit).some((l) => l.includes("w2"))).toBe(false);
    expect(log.at(-1)).toBe("release");
  });

  it("annule la transaction du workspace en échec, rend la connexion et relance l'erreur", async () => {
    const log: string[] = [];
    const pool = fakePool(
      two,
      { workspaceIds: [] },
      { failOn: (sql) => sql.startsWith("delete from tasks ") },
      log,
    );

    await expect(sweepOrphanFixtures(pool)).rejects.toThrow("échec simulé");

    expect(log).toContain("ROLLBACK");
    expect(log).not.toContain("COMMIT");
    expect(log.at(-1)).toBe("release");
  });

  it("s'arrête entre deux workspaces quand le signal d'abandon est levé", async () => {
    const log: string[] = [];
    const signal = { aborted: false };
    const seen = { workspaceIds: [] as string[][] };
    const pool = fakePool(two, seen, {}, log);
    const base = pool.connect as unknown as () => Promise<{
      query: (sql: string, p?: unknown[]) => Promise<unknown>;
    }>;
    (pool as unknown as { connect: unknown }).connect = async () => {
      const client = await base();
      const query = client.query;
      client.query = async (sql, p) => {
        const r = await query(sql, p);
        if (sql === "COMMIT") signal.aborted = true;
        return r;
      };
      return client;
    };

    expect(await sweepOrphanFixtures(pool, { signal })).toBe(1);

    expect(seen.workspaceIds).toEqual([["w1"]]);
    expect(log.filter((l) => l === "BEGIN")).toHaveLength(1);
  });

  it("ne fait aucune requête par le pool tant que son unique connexion est empruntée", async () => {
    const log: string[] = [];
    let held = false;
    const client = {
      query: async (sql: string) => {
        log.push(sql);
        return { rows: [], rowCount: 1 };
      },
      release: () => {
        held = false;
      },
    };
    // Pool à une connexion : une requête de pool pendant un emprunt ne passerait jamais (interblocage).
    const pool = {
      query: async (sql: string) => {
        if (held)
          throw new Error("interblocage : pool.query pendant un emprunt");
        return { rows: sql.startsWith("select") ? two : [] };
      },
      connect: async () => {
        held = true;
        return client;
      },
    } as unknown as Pool;

    expect(await sweepOrphanFixtures(pool)).toBe(2);
    expect(held).toBe(false);
  });

  it("borne l'attente de verrou de chaque transaction", async () => {
    const log: string[] = [];
    const pool = fakePool(two, { workspaceIds: [] }, {}, log);

    await sweepOrphanFixtures(pool);

    expect(log.some((l) => l.startsWith("SET "))).toBe(true);
  });
});
