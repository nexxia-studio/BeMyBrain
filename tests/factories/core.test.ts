import type { Pool } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { deleteCoreFixture, newCoreFixture } from "./core";

// Faux pool propriétaire : enregistre les requêtes, sans base.
function recordingPool() {
  const sql: string[] = [];
  const pool = {
    query: async (text: string) => {
      sql.push(text);
      return { rows: [] };
    },
  } as unknown as Pool;
  return { pool, sql };
}

describe("deleteCoreFixture : clients et catégories", () => {
  it("supprime clients et catégories des deux workspaces, après les tâches et avant les contextes", async () => {
    const { pool, sql } = recordingPool();

    await deleteCoreFixture(pool, newCoreFixture());

    const at = (fragment: string) =>
      sql.findIndex((text) => text.includes(fragment));
    expect(at("delete from clients")).toBeGreaterThan(-1);
    expect(at("delete from task_categories")).toBeGreaterThan(-1);
    expect(at("delete from clients")).toBeGreaterThan(at("delete from tasks "));
    expect(at("delete from clients")).toBeLessThan(at("delete from contexts"));
    expect(at("delete from task_categories")).toBeLessThan(
      at("delete from contexts"),
    );
    expect(at("delete from contexts")).toBeLessThan(
      at("delete from workspaces"),
    );
  });
});
