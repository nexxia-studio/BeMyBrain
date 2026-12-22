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
  GRANT_REFUSAL,
  OK,
  outcome,
  tagged,
  UNIQUE_VIOLATION,
} from "../factories/refusal";

// Migration 0018 (clients, catégories de tâches, unique de contexts), en app_backend, claims posés à la main,
// AUCUN filtre applicatif. Chaque transaction d'app_backend est annulée ; les lignes de départ, posées par le
// propriétaire, partent avec deleteClientsFixture puis deleteCoreFixture.
// Espaces du workspace A : `private` (contextA, Privé), proA1 (a un client), proA2 (a une catégorie), proA3
// (vide). Ces tests exigent la migration 0018 : rouges en local (42P01, relation absente) tant qu'elle n'est
// pas appliquée (jamais avant la fusion de sa PR, gotcha), verts sur la base éphémère de la CI.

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
const parentClientA = randomUUID();
const categoryA = randomUUID();
let proA1 = "";
let proA2 = "";
let proA3 = "";

beforeAll(async () => {
  await tagged(
    (async () => {
      await insertCoreFixture(owner, f);
      proA1 = await insertProContext(owner, f.workspaceA, `pro-A1-${f.run}`);
      proA2 = await insertProContext(owner, f.workspaceA, `pro-A2-${f.run}`);
      proA3 = await insertProContext(owner, f.workspaceA, `pro-A3-${f.run}`);
      await owner.query(
        "insert into clients (id, workspace_id, context_id, name) values ($1, $2, $3, 'HElo Cosmetics')",
        [parentClientA, f.workspaceA, proA1],
      );
      await owner.query(
        "insert into task_categories (id, workspace_id, context_id, name, position) values ($1, $2, $3, 'Support', 0)",
        [categoryA, f.workspaceA, proA2],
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

const INSERT_CLIENT =
  "insert into clients (workspace_id, context_id, parent_id, name) values ($1, $2, $3, $4)";
const INSERT_CATEGORY =
  "insert into task_categories (workspace_id, context_id, name, position) values ($1, $2, $3, 0)";

const addClient = (
  db: PoolClient,
  contextId: string,
  name: string,
  parentId: string | null = null,
) => db.query(INSERT_CLIENT, [f.workspaceA, contextId, parentId, name]);

const addCategory = (db: PoolClient, contextId: string, name: string) =>
  db.query(INSERT_CATEGORY, [f.workspaceA, contextId, name]);

describe("migration 0018 : un client vit dans un espace pro du même workspace", () => {
  it("refuse un client dans un espace Privé (FK), accepte le même dans un espace pro", async () => {
    const attempt = (contextId: string) =>
      outcome(asUser(f.userA, (db) => addClient(db, contextId, "Acme")));

    const outcomes = {
      prive: await attempt(f.contextA),
      pro: await attempt(proA1),
    };

    expect(outcomes).toEqual({ prive: FOREIGN_KEY_VIOLATION, pro: OK });
  });

  it("refuse une marque dans un autre espace que son parent (FK), accepte la même dans l'espace du parent", async () => {
    const attempt = (contextId: string) =>
      outcome(
        asUser(f.userA, (db) =>
          addClient(db, contextId, "Gemology", parentClientA),
        ),
      );

    const outcomes = {
      autreEspace: await attempt(proA2),
      memeEspace: await attempt(proA1),
    };

    expect(outcomes).toEqual({
      autreEspace: FOREIGN_KEY_VIOLATION,
      memeEspace: OK,
    });
  });

  it("refuse parent_id = id (CHECK)", async () => {
    const result = await outcome(
      asUser(f.userA, async (db) => {
        const created = await db.query(`${INSERT_CLIENT} returning id`, [
          f.workspaceA,
          proA1,
          null,
          "Origine",
        ]);
        await db.query("update clients set parent_id = id where id = $1", [
          created.rows[0].id,
        ]);
      }),
    );

    expect(result).toBe(CHECK_VIOLATION);
  });

  it("une marque d'une marque passe en SQL direct (limite assumée : client_depth est tenu par la mutation)", async () => {
    const result = await outcome(
      asUser(f.userA, async (db) => {
        const brand = await db.query(`${INSERT_CLIENT} returning id`, [
          f.workspaceA,
          proA1,
          parentClientA,
          "Gemology",
        ]);
        await addClient(db, proA1, "Sous-marque", brand.rows[0].id);
      }),
    );

    expect(result).toBe(OK);
  });
});

describe("migration 0018 : name_key", () => {
  it("est calculée par la base : minuscules sans accents", async () => {
    const key = await asUser(f.userA, async (db) => {
      await addClient(db, proA1, "Éléonore");
      const read = await db.query(
        "select name_key from clients where workspace_id = $1 and name = 'Éléonore'",
        [f.workspaceA],
      );
      return read.rows[0].name_key as string;
    });

    expect(key).toBe("eleonore");
  });

  it("refuse « gémology » quand « Gemology » existe (unique name_key)", async () => {
    const result = await asUser(f.userA, async (db) => {
      const first = await outcome(
        tagged(
          db.query(INSERT_CLIENT, [f.workspaceA, proA1, null, "Gemology"]),
        ),
      );
      const second = await outcome(
        tagged(
          db.query(INSERT_CLIENT, [f.workspaceA, proA1, null, "gémology"]),
        ),
      );
      return { first, second };
    });

    expect(result).toEqual({ first: OK, second: UNIQUE_VIOLATION });
  });

  it("refuse « GÉMOLOGY » dans un autre espace du même workspace (unicité tous espaces confondus)", async () => {
    const result = await asUser(f.userA, async (db) => {
      const first = await outcome(tagged(addClient(db, proA1, "Gemology")));
      const second = await outcome(tagged(addClient(db, proA3, "GÉMOLOGY")));
      return { first, second };
    });

    expect(result).toEqual({ first: OK, second: UNIQUE_VIOLATION });
  });
});

describe("migration 0018 : catégories, unique par espace", () => {
  it("accepte SEO dans deux espaces du même workspace", async () => {
    const result = await asUser(f.userA, async (db) => {
      const first = await outcome(tagged(addCategory(db, proA1, "SEO")));
      const second = await outcome(tagged(addCategory(db, proA3, "SEO")));
      return { first, second };
    });

    expect(result).toEqual({ first: OK, second: OK });
  });

  it("refuse deux SEO dans le même espace, même avec une autre casse (unique name_key)", async () => {
    const result = await asUser(f.userA, async (db) => {
      const first = await outcome(tagged(addCategory(db, proA1, "SEO")));
      const second = await outcome(tagged(addCategory(db, proA1, "seo")));
      return { first, second };
    });

    expect(result).toEqual({ first: OK, second: UNIQUE_VIOLATION });
  });
});

describe("migration 0018 : droits d'app_backend par colonne", () => {
  it.each([
    ["clients", "delete from clients where id = $1", () => parentClientA],
    [
      "task_categories",
      "delete from task_categories where id = $1",
      () => categoryA,
    ],
  ])("refuse DELETE sur %s (42501, aucun droit)", async (_table, sql, id) => {
    const result = await outcome(
      asUser(f.userA, (db) => db.query(sql, [id()])),
    );

    expect(result).toBe(GRANT_REFUSAL);
  });

  it.each([
    ["clients", "context_id", () => proA3, () => parentClientA],
    ["clients", "context_kind", () => "pro", () => parentClientA],
    ["task_categories", "context_id", () => proA3, () => categoryA],
  ])(
    "refuse la modification de %s.%s (42501, aucun droit)",
    async (table, column, value, id) => {
      const cast = column === "context_kind" ? "" : "::uuid";
      const result = await outcome(
        asUser(f.userA, (db) =>
          db.query(`update ${table} set ${column} = $1${cast} where id = $2`, [
            value(),
            id(),
          ]),
        ),
      );

      expect(result).toBe(GRANT_REFUSAL);
    },
  );

  it("refuse la modification de name_key (colonne générée : refusée à l'analyse, 428C9)", async () => {
    const result = await outcome(
      asUser(f.userA, (db) =>
        db.query("update clients set name_key = 'x' where id = $1", [
          parentClientA,
        ]),
      ),
    );

    expect(result).toBe("428C9");
  });

  it("accepte le renommage, le changement de parent et l'archivage d'un client", async () => {
    const result = await outcome(
      asUser(f.userA, (db) =>
        db.query(
          "update clients set name = 'HElo', parent_id = null, archived_at = now() where id = $1",
          [parentClientA],
        ),
      ),
    );

    expect(result).toBe(OK);
  });
});

describe("migration 0018 : un espace qui a des clients ou des catégories", () => {
  it("ne peut pas passer en Privé s'il a des clients (FK), un espace sans client le peut", async () => {
    const attempt = (contextId: string) =>
      outcome(
        asUser(f.userA, (db) =>
          db.query("update contexts set kind = 'private' where id = $1", [
            contextId,
          ]),
        ),
      );

    const outcomes = {
      avecClients: await attempt(proA1),
      sans: await attempt(proA3),
    };

    expect(outcomes).toEqual({ avecClients: FOREIGN_KEY_VIOLATION, sans: OK });
  });

  it.each([
    ["des clients", () => proA1],
    ["des catégories", () => proA2],
  ])("ne peut pas être supprimé s'il a %s (FK)", async (_label, contextId) => {
    const result = await outcome(
      asUser(f.userA, (db) =>
        db.query("delete from contexts where id = $1", [contextId()]),
      ),
    );

    expect(result).toBe(FOREIGN_KEY_VIOLATION);
  });

  it("peut être supprimé s'il est vide (témoin)", async () => {
    const result = await outcome(
      asUser(f.userA, (db) =>
        db.query("delete from contexts where id = $1", [proA3]),
      ),
    );

    expect(result).toBe(OK);
  });
});

describe("migration 0018 : le catalogue Postgres", () => {
  const TABLES = ["clients", "task_categories"];

  it.each(TABLES)("la RLS est activée sur %s", async (table) => {
    const result = await tagged(
      owner.query(
        "select relrowsecurity from pg_class where oid = ('public.' || $1)::regclass",
        [table],
      ),
    );

    expect(result.rows).toEqual([{ relrowsecurity: true }]);
  });

  it.each(TABLES)(
    "%s a une policy par verbe SELECT, INSERT et UPDATE, aucune DELETE, toutes filtrées par l'appartenance",
    async (table) => {
      const result = await tagged(
        owner.query(
          `select cmd, qual, with_check from pg_policies
           where schemaname = 'public' and tablename = $1 order by cmd`,
          [table],
        ),
      );

      expect(result.rows.map((row) => row.cmd)).toEqual([
        "INSERT",
        "SELECT",
        "UPDATE",
      ]);
      for (const row of result.rows) {
        expect(`${row.qual ?? ""}${row.with_check ?? ""}`).toContain(
          "is_workspace_member",
        );
      }
    },
  );

  it.each(TABLES)(
    "les policies de %s ne visent que le rôle app_backend",
    async (table) => {
      const result = await tagged(
        owner.query(
          `select policyname, roles::text[] as roles from pg_policies
           where schemaname = 'public' and tablename = $1`,
          [table],
        ),
      );

      expect(result.rows).toHaveLength(3);
      for (const row of result.rows) {
        expect(row.roles).toEqual(["app_backend"]);
      }
    },
  );

  it.each(TABLES)(
    "app_guest n'a aucun droit, ni de table ni de colonne, sur %s",
    async (table) => {
      const result = await tagged(
        owner.query(
          `select has_table_privilege('app_guest', ('public.' || $1)::regclass,
                    'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as table_privilege,
                  has_any_column_privilege('app_guest', ('public.' || $1)::regclass,
                    'SELECT, INSERT, UPDATE, REFERENCES') as column_privilege`,
          [table],
        ),
      );

      expect(result.rows).toEqual([
        { table_privilege: false, column_privilege: false },
      ]);
    },
  );

  it.each(TABLES)("name_key de %s est une colonne générée", async (table) => {
    const result = await tagged(
      owner.query(
        `select is_generated, is_nullable from information_schema.columns
         where table_schema = 'public' and table_name = $1 and column_name = 'name_key'`,
        [table],
      ),
    );

    expect(result.rows).toEqual([
      { is_generated: "ALWAYS", is_nullable: "NO" },
    ]);
  });

  it.each(TABLES)(
    "un trigger BEFORE UPDATE tient updated_at sur %s",
    async (table) => {
      const result = await tagged(
        owner.query(
          `select p.proname, (t.tgtype & 2) <> 0 as before_row, (t.tgtype & 16) <> 0 as on_update
         from pg_trigger t join pg_proc p on p.oid = t.tgfoid
         where t.tgrelid = ('public.' || $1)::regclass and not t.tgisinternal`,
          [table],
        ),
      );

      expect(result.rows).toEqual([
        { proname: "set_updated_at", before_row: true, on_update: true },
      ]);
    },
  );
});
