// @vitest-environment node
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createOwnerPool } from "../factories/core";
import { sweepOrphanFixtures } from "../factories/sweep-fixtures";

// Nécessite la branche Neon test (DATABASE_TEST_URL) : rouge en local sans elle, preuve par la CI éphémère.

const ownerUrl = process.env.DATABASE_TEST_URL;
if (!ownerUrl) {
  throw new Error(
    "tests/db/sweep-fixtures.test.ts : DATABASE_TEST_URL requise (branche Neon test). Voir .env.example.",
  );
}

const owner = createOwnerPool(ownerUrl);
const run = randomUUID().slice(0, 8);
const old = randomUUID();
const recent = randomUUID();
const lookalike = randomUUID();
const oldContext = randomUUID();
const ids = [old, recent, lookalike];

async function exists(id: string): Promise<boolean> {
  const r = await owner.query("select 1 from workspaces where id = $1", [id]);
  return r.rows.length === 1;
}

beforeAll(async () => {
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
  await owner.query(
    `insert into workspace_members (workspace_id, user_id, role, locale) values ($1, $2, 'owner', 'fr')`,
    [old, randomUUID()],
  );
});

afterAll(async () => {
  try {
    await owner.query("delete from contexts where workspace_id = any($1)", [
      ids,
    ]);
    await owner.query(
      "delete from workspace_members where workspace_id = any($1)",
      [ids],
    );
    await owner.query("delete from workspaces where id = any($1)", [ids]);
  } finally {
    await owner.end();
  }
});

describe("balayage des workspaces de fixture orphelins", () => {
  it("supprime l'ancien workspace de fixture et ses lignes, pas le récent ni celui au nom voisin", async () => {
    const count = await sweepOrphanFixtures(owner, {
      olderThanMs: 60 * 60 * 1000,
    });
    expect(count).toBeGreaterThanOrEqual(1);
    expect(await exists(old)).toBe(false);
    expect(await exists(recent)).toBe(true);
    expect(await exists(lookalike)).toBe(true);
    const ctx = await owner.query("select 1 from contexts where id = $1", [
      oldContext,
    ]);
    expect(ctx.rows).toHaveLength(0);
  });
});
