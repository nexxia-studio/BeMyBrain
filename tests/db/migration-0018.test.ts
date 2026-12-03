// @vitest-environment node
import { randomUUID } from "node:crypto";

import { Pool, type PoolClient } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createAsUser } from "../factories/backend-tx";
import { deleteClientsFixture, insertProContext } from "../factories/clients";
import {
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../factories/core";
import {
  CHECK_VIOLATION,
  FOREIGN_KEY_VIOLATION,
  OK,
  outcome,
  tagged,
} from "../factories/refusal";

// Migration 0018 (tasks.client_id et tasks.category_id), en app_backend, claims posés à la main, AUCUN filtre
// applicatif. Chaque transaction d'app_backend est annulée ; les lignes de départ, posées par le propriétaire,
// partent dans l'ordre tâches, clients et catégories, espaces (la FK de tasks vers clients l'exige).
// Workspace A : proA1 (client clientA1, catégorie categoryA1), proA2 (client clientA2, catégorie categoryA2),
// tous deux « pro ». Workspace B : contextB (pro), client et catégorie de B.
// Ces tests exigent 0017 et 0018 : rouges en local (42P01 puis colonne absente) tant qu'elles ne sont pas
// appliquées (jamais avant la fusion de leur PR, gotcha), verts sur la base éphémère de la CI.

vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "tests/db/migration-0018.test.ts : DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = new Pool({ connectionString: ownerUrl, max: 1 });
const backend = new Pool({ connectionString: backendUrl, max: 2 });
const f = newCoreFixture();
const clientA1 = randomUUID();
const clientA2 = randomUUID();
const categoryA1 = randomUUID();
const categoryA2 = randomUUID();
const clientB = randomUUID();
const categoryB = randomUUID();
let proA1 = "";
let proA2 = "";

beforeAll(async () => {
  await tagged(
    (async () => {
      await insertCoreFixture(owner, f);
      proA1 = await insertProContext(owner, f.workspaceA, `pro-A1-${f.run}`);
      proA2 = await insertProContext(owner, f.workspaceA, `pro-A2-${f.run}`);
      await owner.query(
        `insert into clients (id, workspace_id, context_id, name) values
          ($1, $3, $4, 'Client A1'), ($2, $3, $5, 'Client A2'), ($6, $7, $8, 'Client B')`,
        [
          clientA1,
          clientA2,
          f.workspaceA,
          proA1,
          proA2,
          clientB,
          f.workspaceB,
          f.contextB,
        ],
      );
      await owner.query(
        `insert into task_categories (id, workspace_id, context_id, name, position) values
          ($1, $3, $4, 'Cat A1', 0), ($2, $3, $5, 'Cat A2', 0), ($6, $7, $8, 'Cat B', 0)`,
        [
          categoryA1,
          categoryA2,
          f.workspaceA,
          proA1,
          proA2,
          categoryB,
          f.workspaceB,
          f.contextB,
        ],
      );
    })(),
  );
});

afterAll(async () => {
  try {
    await tagged(
      (async () => {
        // Les tâches d'abord : tasks_client_fk et tasks_category_fk (NO ACTION) retiennent clients et catégories.
        await owner.query("delete from tasks where workspace_id = any($1)", [
          [f.workspaceA, f.workspaceB],
        ]);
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

type Link = { clientId?: string | null; categoryId?: string | null };

/** Tâche du workspace A, côté pro (les espaces de test sont pro), avec le client et la catégorie voulus. */
const addTask = (
  db: PoolClient,
  contextId: string | null,
  { clientId = null, categoryId = null }: Link = {},
) =>
  db.query(
    `insert into tasks (workspace_id, side, context_id, title, origin, client_id, category_id)
     values ($1, 'pro', $2, 'Tâche de test', 'app', $3, $4)`,
    [f.workspaceA, contextId, clientId, categoryId],
  );

describe("migration 0018 : le client d'une tâche est de l'espace de la tâche", () => {
  it("refuse un client d'un autre espace (FK), accepte celui de l'espace de la tâche", async () => {
    const attempt = (clientId: string) =>
      outcome(asUser(f.userA, (db) => addTask(db, proA1, { clientId })));

    const outcomes = {
      autreEspace: await attempt(clientA2),
      memeEspace: await attempt(clientA1),
    };

    expect(outcomes).toEqual({
      autreEspace: FOREIGN_KEY_VIOLATION,
      memeEspace: OK,
    });
  });

  it("refuse un client d'un autre workspace (FK), même avec l'espace de la tâche valide", async () => {
    const result = await outcome(
      asUser(f.userA, (db) => addTask(db, proA1, { clientId: clientB })),
    );

    expect(result).toBe(FOREIGN_KEY_VIOLATION);
  });

  it("refuse client_id avec context_id NULL (CHECK)", async () => {
    const attempt = (clientId: string | null) =>
      outcome(asUser(f.userA, (db) => addTask(db, null, { clientId })));

    const outcomes = {
      avecClient: await attempt(clientA1),
      sansClient: await attempt(null),
    };

    expect(outcomes).toEqual({ avecClient: CHECK_VIOLATION, sansClient: OK });
  });

  it("refuse de changer le client d'une tâche pour celui d'un autre espace (UPDATE), accepte celui du sien", async () => {
    const attempt = (clientId: string) =>
      outcome(
        asUser(f.userA, async (db) => {
          const created = await db.query<{ id: string }>(
            `insert into tasks (workspace_id, side, context_id, title, origin)
             values ($1, 'pro', $2, 'Tâche de test', 'app') returning id`,
            [f.workspaceA, proA1],
          );
          await db.query("update tasks set client_id = $1 where id = $2", [
            clientId,
            created.rows[0].id,
          ]);
        }),
      );

    const outcomes = {
      autreEspace: await attempt(clientA2),
      memeEspace: await attempt(clientA1),
    };

    expect(outcomes).toEqual({
      autreEspace: FOREIGN_KEY_VIOLATION,
      memeEspace: OK,
    });
  });
});

describe("migration 0018 : la catégorie d'une tâche est de l'espace de la tâche", () => {
  it("refuse une catégorie d'un autre espace (FK), accepte celle de l'espace de la tâche", async () => {
    const attempt = (categoryId: string) =>
      outcome(asUser(f.userA, (db) => addTask(db, proA1, { categoryId })));

    const outcomes = {
      autreEspace: await attempt(categoryA2),
      memeEspace: await attempt(categoryA1),
    };

    expect(outcomes).toEqual({
      autreEspace: FOREIGN_KEY_VIOLATION,
      memeEspace: OK,
    });
  });

  it("refuse une catégorie d'un autre workspace (FK), même avec l'espace de la tâche valide", async () => {
    const result = await outcome(
      asUser(f.userA, (db) => addTask(db, proA1, { categoryId: categoryB })),
    );

    expect(result).toBe(FOREIGN_KEY_VIOLATION);
  });

  it("refuse category_id avec context_id NULL (CHECK)", async () => {
    const attempt = (categoryId: string | null) =>
      outcome(asUser(f.userA, (db) => addTask(db, null, { categoryId })));

    const outcomes = {
      avecCategorie: await attempt(categoryA1),
      sansCategorie: await attempt(null),
    };

    expect(outcomes).toEqual({
      avecCategorie: CHECK_VIOLATION,
      sansCategorie: OK,
    });
  });

  it("refuse de changer la catégorie d'une tâche pour celle d'un autre espace (UPDATE), accepte celle du sien", async () => {
    const attempt = (categoryId: string) =>
      outcome(
        asUser(f.userA, async (db) => {
          const created = await db.query<{ id: string }>(
            `insert into tasks (workspace_id, side, context_id, title, origin)
             values ($1, 'pro', $2, 'Tâche de test', 'app') returning id`,
            [f.workspaceA, proA1],
          );
          await db.query("update tasks set category_id = $1 where id = $2", [
            categoryId,
            created.rows[0].id,
          ]);
        }),
      );

    const outcomes = {
      autreEspace: await attempt(categoryA2),
      memeEspace: await attempt(categoryA1),
    };

    expect(outcomes).toEqual({
      autreEspace: FOREIGN_KEY_VIOLATION,
      memeEspace: OK,
    });
  });
});

describe("migration 0018 : une tâche liée ne peut pas quitter son espace", () => {
  // Tâche de départ posée dans la transaction (annulée), avec le lien voulu, puis l'UPDATE testé.
  const moveLinked = (link: Link, set: string, params: unknown[]) =>
    outcome(
      asUser(f.userA, async (db) => {
        const created = await db.query<{ id: string }>(
          `insert into tasks (workspace_id, side, context_id, title, origin, client_id, category_id)
           values ($1, 'pro', $2, 'Tâche de test', 'app', $3, $4) returning id`,
          [f.workspaceA, proA1, link.clientId ?? null, link.categoryId ?? null],
        );
        await db.query(`update tasks set ${set} where id = $1`, [
          created.rows[0].id,
          ...params,
        ]);
      }),
    );

  // Les refus attendus : 23503 (FK composite) ou 23514 (CHECK) ; l'ordre exact de Postgres n'est pas garanti.
  const refused = expect.stringMatching(/^(23503|23514)$/);

  it("refuse de déplacer vers un autre espace une tâche qui porte un client, accepte sans client", async () => {
    const outcomes = {
      avecClient: await moveLinked({ clientId: clientA1 }, "context_id = $2", [
        proA2,
      ]),
      sansClient: await moveLinked({}, "context_id = $2", [proA2]),
    };

    expect(outcomes).toEqual({ avecClient: refused, sansClient: OK });
  });

  it("refuse de déplacer vers un autre espace une tâche qui porte une catégorie, accepte sans catégorie", async () => {
    const outcomes = {
      avecCategorie: await moveLinked(
        { categoryId: categoryA1 },
        "context_id = $2",
        [proA2],
      ),
      sansCategorie: await moveLinked({}, "context_id = $2", [proA2]),
    };

    expect(outcomes).toEqual({ avecCategorie: refused, sansCategorie: OK });
  });

  it("refuse de vider context_id d'une tâche qui porte un client ou une catégorie, accepte sans lien", async () => {
    const outcomes = {
      avecClient: await moveLinked(
        { clientId: clientA1 },
        "context_id = null",
        [],
      ),
      avecCategorie: await moveLinked(
        { categoryId: categoryA1 },
        "context_id = null",
        [],
      ),
      sansLien: await moveLinked({}, "context_id = null", []),
    };

    expect(outcomes).toEqual({
      avecClient: refused,
      avecCategorie: refused,
      sansLien: OK,
    });
  });

  it("refuse de passer côté privé une tâche liée (FK), le même UPDATE sans changement de côté passe", async () => {
    const outcomes = {
      clientPrive: await moveLinked(
        { clientId: clientA1 },
        "side = 'private'",
        [],
      ),
      categoriePrive: await moveLinked(
        { categoryId: categoryA1 },
        "side = 'private'",
        [],
      ),
      temoinSansChangement: await moveLinked(
        { clientId: clientA1 },
        "side = 'pro'",
        [],
      ),
    };

    expect(outcomes).toEqual({
      clientPrive: FOREIGN_KEY_VIOLATION,
      categoriePrive: FOREIGN_KEY_VIOLATION,
      temoinSansChangement: OK,
    });
  });
});

describe("migration 0018 : droits d'app_backend sur tasks", () => {
  it("client_id et category_id ont INSERT et UPDATE ; la 0018 n'ajoute aucune autre colonne", async () => {
    const result = await tagged(
      owner.query(
        `select
           (select array_agg(a.attname::text order by a.attname)
              from pg_attribute a
              where a.attrelid = 'public.tasks'::regclass and a.attnum > 0 and not a.attisdropped
                and has_column_privilege('app_backend', a.attrelid, a.attnum, 'INSERT')) as insert_columns,
           (select array_agg(a.attname::text order by a.attname)
              from pg_attribute a
              where a.attrelid = 'public.tasks'::regclass and a.attnum > 0 and not a.attisdropped
                and has_column_privilege('app_backend', a.attrelid, a.attnum, 'UPDATE')) as update_columns`,
      ),
    );

    // Colonnes de 0006 et 0008, plus les deux de 0018.
    expect(result.rows).toEqual([
      {
        insert_columns: [
          "category_id",
          "client_id",
          "completed_at",
          "context_id",
          "due_date",
          "due_time",
          "notes",
          "origin",
          "parent_id",
          "priority",
          "side",
          "sort_key",
          "status_category",
          "title",
          "workspace_id",
        ],
        update_columns: [
          "category_id",
          "client_id",
          "completed_at",
          "context_id",
          "deleted_at",
          "due_date",
          "due_time",
          "notes",
          "parent_id",
          "priority",
          "side",
          "sort_key",
          "status_category",
          "title",
        ],
      },
    ]);
  });
});

describe("migration 0018 : rétrocompatibilité", () => {
  it("l'ancien code (insertion sans client ni catégorie, avec ou sans espace) passe", async () => {
    const outcomes = {
      sansEspace: await outcome(asUser(f.userA, (db) => addTask(db, null))),
      avecEspace: await outcome(asUser(f.userA, (db) => addTask(db, proA1))),
      espacePrive: await outcome(
        asUser(f.userA, (db) =>
          db.query(
            `insert into tasks (workspace_id, side, context_id, title, origin)
             values ($1, 'private', $2, 'Tâche de test', 'app')`,
            [f.workspaceA, f.contextA],
          ),
        ),
      ),
    };

    expect(outcomes).toEqual({
      sansEspace: OK,
      avecEspace: OK,
      espacePrive: OK,
    });
  });

  it("les deux colonnes sont NULL par défaut", async () => {
    const row = await tagged(
      asUser(f.userA, async (db) => {
        const created = await db.query<{
          client_id: string | null;
          category_id: string | null;
        }>(
          `insert into tasks (workspace_id, side, context_id, title, origin)
           values ($1, 'pro', $2, 'Tâche de test', 'app') returning client_id, category_id`,
          [f.workspaceA, proA1],
        );
        return created.rows[0];
      }),
    );

    expect(row).toEqual({ client_id: null, category_id: null });
  });
});
