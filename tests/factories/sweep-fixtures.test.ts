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

  // Faux pool dont le pré-filtre SQL laisse passer tout : seul le filtre JS protège.
  function fakePool(
    rows: { id: string; name: string; created_at: Date }[],
    deletedFrom: { workspaceIds: string[][] },
  ): Pool {
    return {
      query: async (sql: string, params: unknown[]) => {
        if (sql.startsWith("select")) return { rows };
        if (sql.startsWith("delete from workspaces")) {
          deletedFrom.workspaceIds.push(params[0] as string[]);
          return { rowCount: (params[0] as string[]).length };
        }
        return { rows: [], rowCount: 0 };
      },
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
});
