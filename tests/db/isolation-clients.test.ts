// @vitest-environment node
import { randomUUID } from "node:crypto";

import { Pool, type PoolClient } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createAsUser } from "../factories/backend-tx";
import { deleteClientsFixture, insertProContext } from "../factories/clients";
import {
  deleteCoreFixture,
  insertCoreFixture,
  insertDualMember,
  newCoreFixture,
} from "../factories/core";
import {
  FOREIGN_KEY_VIOLATION,
  GRANT_REFUSAL,
  OK,
  outcome,
  RLS_REFUSAL,
  tagged,
} from "../factories/refusal";

// Isolation des clients et des catégories de tâches (drizzle/0018, ADR-002), en app_backend, claims posés à la
// main, AUCUN filtre applicatif. Le workspace A a un espace pro (proA), le B a contextB (pro). Les lignes de
// départ, posées par le propriétaire, partent avec deleteClientsFixture puis deleteCoreFixture.
// Ces tests exigent la migration 0018 : rouges en local (42P01) tant qu'elle n'est pas appliquée (jamais avant
// la fusion de sa PR, gotcha), verts sur la base éphémère de la CI.

vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "tests/db/isolation-clients.test.ts : DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = new Pool({ connectionString: ownerUrl, max: 1 });
const backend = new Pool({ connectionString: backendUrl, max: 2 });
const f = newCoreFixture();
const clientA = randomUUID();
const clientB = randomUUID();
const categoryA = randomUUID();
const categoryB = randomUUID();
let proA = "";
const BOTH = [f.workspaceA, f.workspaceB];

beforeAll(async () => {
  await tagged(
    (async () => {
      await insertCoreFixture(owner, f);
      await insertDualMember(owner, f);
      proA = await insertProContext(owner, f.workspaceA, `pro-A-${f.run}`);
      await owner.query(
        `insert into clients (id, workspace_id, context_id, name) values
           ($1, $2, $3, 'Client A'), ($4, $5, $6, 'Client B')`,
        [clientA, f.workspaceA, proA, clientB, f.workspaceB, f.contextB],
      );
      await owner.query(
        `insert into task_categories (id, workspace_id, context_id, name, position) values
           ($1, $2, $3, 'Cat A', 0), ($4, $5, $6, 'Cat B', 0)`,
        [categoryA, f.workspaceA, proA, categoryB, f.workspaceB, f.contextB],
      );
    })(),
  );
});

afterAll(async () => {
  try {
    await tagged(
      (async () => {
        await deleteClientsFixture(owner, f);
        await deleteCoreFixture(owner, f);
      })(),
    );
  } finally {
    await Promise.all([owner.end(), backend.end()]);
  }
});

const rawAsUser = createAsUser(backend);
const asUser: typeof rawAsUser = (sub, run) => tagged(rawAsUser(sub, run));

async function count(db: PoolClient, table: string, workspaceIds: string[]) {
  const result = await db.query(
    `select count(*)::int as n from ${table} where workspace_id = any($1)`,
    [workspaceIds],
  );
  return result.rows[0].n as number;
}

const TABLES = ["clients", "task_categories"];

const INSERT_CLIENT =
  "insert into clients (workspace_id, context_id, name) values ($1, $2, 'Nouveau')";
const INSERT_CATEGORY =
  "insert into task_categories (workspace_id, context_id, name, position) values ($1, $2, 'Nouvelle', 5)";

describe("isolation des clients et des catégories : lecture", () => {
  it.each(TABLES)(
    "l'utilisateur de B ne lit rien de A dans %s",
    async (table) => {
      const seen = await asUser(f.userB, (db) =>
        count(db, table, [f.workspaceA]),
      );

      expect(seen).toBe(0);
    },
  );

  it.each(TABLES)("sans claims, ne lit rien dans %s", async (table) => {
    const seen = await asUser(null, (db) => count(db, table, BOTH));

    expect(seen).toBe(0);
  });

  it("un membre de A lit les lignes de A et aucune de B", async () => {
    const seen = await asUser(f.userA2, async (db) => ({
      clients: await count(db, "clients", BOTH),
      categories: await count(db, "task_categories", BOTH),
    }));

    expect(seen).toEqual({ clients: 1, categories: 1 });
  });

  it("un membre des deux workspaces lit les lignes de chacun", async () => {
    const seen = await asUser(f.userAB, async (db) => ({
      clients: await count(db, "clients", BOTH),
      categories: await count(db, "task_categories", BOTH),
    }));

    expect(seen).toEqual({ clients: 2, categories: 2 });
  });
});

describe("isolation des clients et des catégories : écriture croisée", () => {
  it("l'utilisateur de B ne crée rien dans A, un membre de A le peut (même instruction)", async () => {
    const attempt = (sub: string) =>
      Promise.all([
        outcome(
          asUser(sub, (db) => db.query(INSERT_CLIENT, [f.workspaceA, proA])),
        ),
        outcome(
          asUser(sub, (db) => db.query(INSERT_CATEGORY, [f.workspaceA, proA])),
        ),
      ]);

    const outcomes = {
      userB: await attempt(f.userB),
      memberOfA: await attempt(f.userA2),
    };

    expect(outcomes).toEqual({
      userB: [RLS_REFUSAL, RLS_REFUSAL],
      memberOfA: [OK, OK],
    });
  });

  it.each([
    [
      "clients",
      "update clients set name = 'pirate' where id = $1",
      () => clientA,
    ],
    [
      "task_categories",
      "update task_categories set name = 'pirate' where id = $1",
      () => categoryA,
    ],
  ])(
    "l'utilisateur de B ne modifie aucune ligne de A dans %s",
    async (_table, sql, id) => {
      const rows = await asUser(
        f.userB,
        async (db) => (await db.query(sql, [id()])).rowCount,
      );

      expect(rows).toBe(0);
    },
  );

  it("l'utilisateur de B ne peut pas rattacher une ligne de son workspace à un espace de A (FK composite)", async () => {
    const attempt = (workspaceId: string, contextId: string) =>
      Promise.all([
        outcome(
          asUser(f.userB, (db) =>
            db.query(INSERT_CLIENT, [workspaceId, contextId]),
          ),
        ),
        outcome(
          asUser(f.userB, (db) =>
            db.query(INSERT_CATEGORY, [workspaceId, contextId]),
          ),
        ),
      ]);

    const outcomes = {
      espaceDeA: await attempt(f.workspaceB, proA),
      sonEspace: await attempt(f.workspaceB, f.contextB),
    };

    expect(outcomes).toEqual({
      espaceDeA: [FOREIGN_KEY_VIOLATION, FOREIGN_KEY_VIOLATION],
      sonEspace: [OK, OK],
    });
  });

  it("l'utilisateur de B ne déplace pas une ligne de B vers A (aucun droit sur workspace_id)", async () => {
    const result = await outcome(
      asUser(f.userB, (db) =>
        db.query("update clients set workspace_id = $1 where id = $2", [
          f.workspaceA,
          clientB,
        ]),
      ),
    );

    expect(result).toBe(GRANT_REFUSAL);
  });

  it("l'utilisateur de B ne déplace pas une catégorie de B vers A (aucun droit sur workspace_id)", async () => {
    const result = await outcome(
      asUser(f.userB, (db) =>
        db.query("update task_categories set workspace_id = $1 where id = $2", [
          f.workspaceA,
          categoryB,
        ]),
      ),
    );

    expect(result).toBe(GRANT_REFUSAL);
  });
});
