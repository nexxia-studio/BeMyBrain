// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PoolClient } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createOwnerPool } from "../factories/core";
import { errorTag } from "../factories/error-tag";
import { createTestPool } from "../factories/pool";
import { sweepOrphanFixtures } from "../factories/sweep-fixtures";

// Nécessite la branche Neon test (DATABASE_TEST_URL) : rouge en local sans elle, preuve par la CI éphémère.

const ownerUrl = process.env.DATABASE_TEST_URL;
if (!ownerUrl) {
  throw new Error(
    "tests/db/sweep-fixtures.test.ts : DATABASE_TEST_URL requise (branche Neon test). Voir .env.example.",
  );
}

// Base éphémère de la CI environ cinq fois plus lente : délais des fichiers lents (cf. src/modules/tasks).
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const owner = createOwnerPool(ownerUrl);
// Second pool (2 connexions) pour le balayage et les lectures de contrôle : jamais de requête qui attende
// la seule connexion de `owner`.
const control = createTestPool(ownerUrl, { max: 2, tagErrors: true });
const run = randomUUID().slice(0, 8);
const old = randomUUID();
const recent = randomUUID();
const lookalike = randomUUID();
const oldContext = randomUUID();
const oldTask = randomUUID();
const oldList = randomUUID();
const oldItem = randomUUID();
const ids = [old, recent, lookalike];

async function exists(id: string): Promise<boolean> {
  const r = await control.query("select 1 from workspaces where id = $1", [id]);
  return r.rows.length === 1;
}

beforeAll(async () => {
  // Une seule transaction, attente de verrou bornée : un blocage devient une erreur (55P03) étiquetée.
  const client = await owner.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '10s'");
    await insertRows(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw new Error(`préparation en échec (${errorTag(error)})`);
  } finally {
    client.release();
  }
});

async function insertRows(owner: Pick<PoolClient, "query">): Promise<void> {
  await owner.query(
    `insert into workspaces (id, name, created_at) values
      ($1, $4, now() - interval '3 hours'),
      ($2, $5, now()),
      ($3, $6, now() - interval '3 hours')`,
    [
      old,
      recent,
      lookalike,
      `test-A-${run}`,
      `test-B-${run}`,
      `test-A-${run}x`,
    ],
  );
  await owner.query(
    `insert into contexts (id, workspace_id, name, kind, position) values ($1, $2, 'ctx', 'private', 0)`,
    [oldContext, old],
  );
  // Une tâche (FK vers contexts) et une liste de Courses avec un article (FK composite vers la liste) :
  // le balayage échoue en 23503 si DELETE_ORDER met un parent avant son enfant.
  await owner.query(
    `insert into tasks (id, workspace_id, side, context_id, parent_id, title, origin, created_by, deleted_at)
     values ($1, $2, 'private', $3, null, 'Ancienne', 'app', $4, null)`,
    [oldTask, old, oldContext, randomUUID()],
  );
  await owner.query(
    `insert into shopping_lists (id, workspace_id, name) values ($1, $2, 'Courses')`,
    [oldList, old],
  );
  await owner.query(
    `insert into shopping_items (id, workspace_id, list_id, label, aisle_key, checked_at)
     values ($1, $2, $3, 'pommes', 'produce', null)`,
    [oldItem, old, oldList],
  );
  await owner.query(
    `insert into workspace_members (workspace_id, user_id, role, locale) values ($1, $2, 'owner', 'fr')`,
    [old, randomUUID()],
  );
}

afterAll(async () => {
  try {
    for (const table of ["shopping_items", "shopping_lists", "tasks"]) {
      await owner.query(`delete from ${table} where workspace_id = any($1)`, [
        ids,
      ]);
    }
    await owner.query("delete from contexts where workspace_id = any($1)", [
      ids,
    ]);
    await owner.query(
      "delete from workspace_members where workspace_id = any($1)",
      [ids],
    );
    await owner.query("delete from workspaces where id = any($1)", [ids]);
  } finally {
    await Promise.all(
      [owner.end(), control.end()].map((p) => p.catch(() => undefined)),
    );
  }
});

describe("balayage des workspaces de fixture orphelins", () => {
  it("supprime l'ancien workspace de fixture et ses lignes, pas le récent ni celui au nom voisin", async () => {
    const count = await sweepOrphanFixtures(control, {
      olderThanMs: 60 * 60 * 1000,
    });
    expect(count).toBeGreaterThanOrEqual(1);
    expect(await exists(old)).toBe(false);
    expect(await exists(recent)).toBe(true);
    expect(await exists(lookalike)).toBe(true);
    const ctx = await control.query("select 1 from contexts where id = $1", [
      oldContext,
    ]);
    expect(ctx.rows).toHaveLength(0);
    for (const [table, id] of [
      ["tasks", oldTask],
      ["shopping_lists", oldList],
      ["shopping_items", oldItem],
    ] as const) {
      const rows = await control.query(`select 1 from ${table} where id = $1`, [
        id,
      ]);
      expect(rows.rows).toHaveLength(0);
    }
  });
});
