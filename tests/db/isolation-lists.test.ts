// @vitest-environment node
import { Pool, type PoolClient } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createAsUser } from "../factories/backend-tx";
import {
  deleteCoreFixture,
  insertCoreFixture,
  insertDualMember,
  newCoreFixture,
} from "../factories/core";
import {
  deleteListsFixture,
  insertListsFixture,
  newListsFixture,
} from "../factories/lists";
import {
  CHECK_VIOLATION,
  FOREIGN_KEY_VIOLATION,
  GRANT_REFUSAL,
  OK,
  outcome,
  RLS_REFUSAL,
  tagged,
  UNIQUE_VIOLATION,
} from "../factories/refusal";

// Isolation et contraintes des trois tables de la wishlist et de la bucket list (drizzle/0016, ADR-002),
// en app_backend, claims posés à la main, AUCUN filtre applicatif. Les `= any(...)` restreignent aux
// lignes de ce run. Chaque transaction d'app_backend est annulée ; les lignes de départ, posées par le
// propriétaire, partent avec deleteListsFixture puis deleteCoreFixture.
// Ces tests exigent la migration 0016 : rouges en local tant qu'elle n'est pas appliquée (jamais avant
// la fusion de sa PR, gotcha), verts sur la base éphémère de la CI.

vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "tests/db/isolation-lists.test.ts : DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = new Pool({ connectionString: ownerUrl, max: 1 });
const backend = new Pool({ connectionString: backendUrl, max: 2 });
const f = newCoreFixture();
const l = newListsFixture();
const BOTH = [f.workspaceA, f.workspaceB];

beforeAll(async () => {
  await tagged(
    (async () => {
      await insertCoreFixture(owner, f);
      await insertDualMember(owner, f);
      await insertListsFixture(owner, f, l);
    })(),
  );
});

afterAll(async () => {
  try {
    await tagged(
      (async () => {
        await deleteListsFixture(owner, f);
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

const TABLES = ["list_categories", "wishlist_items", "bucket_items"];

describe("isolation des listes d'envies : lecture", () => {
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
      categories: await count(db, "list_categories", BOTH),
      wishes: await count(db, "wishlist_items", BOTH),
      buckets: await count(db, "bucket_items", BOTH),
    }));

    expect(seen).toEqual({ categories: 2, wishes: 1, buckets: 1 });
  });
});

describe("isolation des listes d'envies : écriture croisée", () => {
  const INSERT_CATEGORY =
    "insert into list_categories (workspace_id, kind, name, position) values ($1, 'wishlist', 'Autre à moi', 5)";
  const INSERT_WISH =
    "insert into wishlist_items (workspace_id, title, category_id) values ($1, 'x', $2)";
  const INSERT_BUCKET =
    "insert into bucket_items (workspace_id, title, category_id) values ($1, 'x', $2)";

  it("l'utilisateur de B ne crée rien dans A, un membre de A le peut (même instruction)", async () => {
    const attempt = (sub: string) =>
      Promise.all([
        outcome(asUser(sub, (db) => db.query(INSERT_CATEGORY, [f.workspaceA]))),
        outcome(
          asUser(sub, (db) =>
            db.query(INSERT_WISH, [f.workspaceA, l.wishCategoryA]),
          ),
        ),
        outcome(
          asUser(sub, (db) =>
            db.query(INSERT_BUCKET, [f.workspaceA, l.bucketCategoryA]),
          ),
        ),
      ]);

    const outcomes = {
      userB: await attempt(f.userB),
      memberOfA: await attempt(f.userA2),
    };

    expect(outcomes).toEqual({
      userB: [RLS_REFUSAL, RLS_REFUSAL, RLS_REFUSAL],
      memberOfA: [OK, OK, OK],
    });
  });

  it.each([
    [
      "list_categories",
      "update list_categories set position = 9 where id = $1",
      () => l.wishCategoryA,
    ],
    [
      "wishlist_items",
      "update wishlist_items set title = 'pirate' where id = $1",
      () => l.wishItemA,
    ],
    [
      "bucket_items",
      "update bucket_items set title = 'pirate' where id = $1",
      () => l.bucketItemA,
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

  it.each([
    [
      "list_categories",
      "delete from list_categories where id = $1",
      () => l.bucketCategoryA,
    ],
    [
      "wishlist_items",
      "delete from wishlist_items where id = $1",
      () => l.wishItemA,
    ],
    [
      "bucket_items",
      "delete from bucket_items where id = $1",
      () => l.bucketItemA,
    ],
  ])(
    "l'utilisateur de B ne supprime aucune ligne de A dans %s",
    async (_table, sql, id) => {
      const rows = await asUser(
        f.userB,
        async (db) => (await db.query(sql, [id()])).rowCount,
      );

      expect(rows).toBe(0);
    },
  );

  it("un membre de A modifie réellement une ligne de A (témoin des UPDATE refusés de B)", async () => {
    const rows = await asUser(
      f.userA2,
      async (db) =>
        (
          await db.query(
            "update wishlist_items set title = 'modifié' where id = $1",
            [l.wishItemA],
          )
        ).rowCount,
    );

    expect(rows).toBe(1);
  });

  it("un membre de A supprime un souhait de A", async () => {
    const rows = await asUser(
      f.userA2,
      async (db) =>
        (
          await db.query("delete from wishlist_items where id = $1", [
            l.wishItemA,
          ])
        ).rowCount,
    );

    expect(rows).toBe(1);
  });

  it("un membre des deux workspaces ne range pas un souhait de A dans une catégorie de B (clé étrangère composite)", async () => {
    const move = asUser(f.userAB, (db) =>
      db.query(
        "insert into wishlist_items (workspace_id, title, category_id) values ($1, 'x', $2)",
        [f.workspaceA, l.wishCategoryB],
      ),
    );

    expect(await outcome(move)).toBe(FOREIGN_KEY_VIOLATION);
  });

  it("workspace_id, kind et updated_at ne sont jamais modifiables par l'app (droit, pas RLS)", async () => {
    const attempt = (sql: string, id: string) =>
      outcome(asUser(f.userA, (db) => db.query(sql, [id])));

    const outcomes = [
      await attempt(
        "update list_categories set workspace_id = workspace_id where id = $1",
        l.wishCategoryA,
      ),
      await attempt(
        "update list_categories set kind = 'wishlist' where id = $1",
        l.wishCategoryA,
      ),
      await attempt(
        "update list_categories set key = 'tech' where id = $1",
        l.wishCategoryA,
      ),
      await attempt(
        "update wishlist_items set workspace_id = workspace_id where id = $1",
        l.wishItemA,
      ),
      await attempt(
        "update wishlist_items set kind = 'wishlist' where id = $1",
        l.wishItemA,
      ),
      await attempt(
        "update bucket_items set kind = 'bucket' where id = $1",
        l.bucketItemA,
      ),
      await attempt(
        "update bucket_items set updated_at = now() where id = $1",
        l.bucketItemA,
      ),
    ];

    expect(outcomes).toEqual(Array(7).fill(GRANT_REFUSAL));
  });
});

describe("list_categories : contraintes", () => {
  const insert = (kind: string, key: string | null, name: string | null) =>
    outcome(
      asUser(f.userA, (db) =>
        db.query(
          "insert into list_categories (workspace_id, kind, key, name, position) values ($1, $2, $3, $4, 1)",
          [f.workspaceA, kind, key, name],
        ),
      ),
    );

  it("refuse un kind hors wishlist|bucket", async () => {
    const outcomes = {
      shopping: await insert("shopping", "x", null),
      empty: await insert("", "x", null),
      wishlist: await insert("wishlist", "maison", null),
      bucket: await insert("bucket", "maison", null),
    };

    expect(outcomes).toEqual({
      shopping: CHECK_VIOLATION,
      empty: CHECK_VIOLATION,
      wishlist: OK,
      bucket: OK,
    });
  });

  it("une catégorie de base est unique par (workspace, kind, clé)", async () => {
    const outcomes = {
      sameKindSameKey: await insert("wishlist", "tech", null),
      otherKindSameKey: await insert("bucket", "tech", null),
    };

    expect(outcomes).toEqual({
      sameKindSameKey: UNIQUE_VIOLATION,
      otherKindSameKey: OK,
    });
  });

  it("la même clé de base existe dans A et dans B (unicité par workspace)", async () => {
    const seen = await tagged(
      owner.query(
        "select count(*)::int as n from list_categories where kind = 'wishlist' and key = 'tech' and workspace_id = any($1)",
        [BOTH],
      ),
    );

    expect(seen.rows[0].n).toBe(2);
  });

  it("plusieurs catégories d'Antoine (clé NULL) peuvent porter des noms différents ou le même nom", async () => {
    const outcomes = [
      await insert("wishlist", null, "Jardin"),
      await insert("wishlist", null, "Bricolage"),
      await insert("wishlist", null, "Jardin"),
    ];

    expect(outcomes).toEqual([OK, OK, OK]);
  });

  it("refuse une catégorie sans clé ni nom, un nom vide, un nom trop long", async () => {
    const outcomes = {
      noLabel: await insert("wishlist", null, null),
      blankName: await insert("wishlist", null, "   "),
      longName: await insert("wishlist", null, "x".repeat(41)),
    };

    expect(outcomes).toEqual({
      noLabel: CHECK_VIOLATION,
      blankName: CHECK_VIOLATION,
      longName: CHECK_VIOLATION,
    });
  });

  it("refuse une position négative", async () => {
    const negative = asUser(f.userA, (db) =>
      db.query(
        "insert into list_categories (workspace_id, kind, name, position) values ($1, 'wishlist', 'Z', -1)",
        [f.workspaceA],
      ),
    );

    expect(await outcome(negative)).toBe(CHECK_VIOLATION);
  });

  it("la base refuse de supprimer « Autre » (clé other), même vide, et laisse supprimer une catégorie sans clé vide", async () => {
    const deleted = await asUser(f.userA, async (db) => {
      const other = await db.query(
        "insert into list_categories (workspace_id, kind, key, position) values ($1, 'wishlist', 'other', 7) returning id",
        [f.workspaceA],
      );
      const custom = await db.query(
        "insert into list_categories (workspace_id, kind, name, position) values ($1, 'wishlist', 'Jardin', 8) returning id",
        [f.workspaceA],
      );
      const remove = async (id: string) =>
        (await db.query("delete from list_categories where id = $1", [id]))
          .rowCount;
      return {
        other: await remove(other.rows[0].id),
        custom: await remove(custom.rows[0].id),
      };
    });

    expect(deleted).toEqual({ other: 0, custom: 1 });
  });

  it("une catégorie encore utilisée ne se supprime pas (clé étrangère)", async () => {
    const remove = asUser(f.userA, (db) =>
      db.query("delete from list_categories where id = $1", [l.wishCategoryA]),
    );

    expect(await outcome(remove)).toBe(FOREIGN_KEY_VIOLATION);
  });
});

describe("wishlist_items : contraintes", () => {
  const insert = (columns: string, values: string, params: unknown[] = []) =>
    outcome(
      asUser(f.userA, (db) =>
        db.query(
          `insert into wishlist_items (workspace_id, category_id, ${columns}) values ($1, $2, ${values})`,
          [f.workspaceA, l.wishCategoryA, ...params],
        ),
      ),
    );

  it("refuse un price_cents négatif, accepte 0 et l'absence de prix", async () => {
    const outcomes = {
      negative: await insert("title, price_cents", "'x', -1"),
      zero: await insert("title, price_cents", "'x', 0"),
      none: await insert("title", "'x'"),
    };

    expect(outcomes).toEqual({ negative: CHECK_VIOLATION, zero: OK, none: OK });
  });

  it("borne price_cents à 100000000 : la borne passe, borne + 1 est refusée", async () => {
    const outcomes = {
      atLimit: await insert("title, price_cents", "'x', 100000000"),
      overLimit: await insert("title, price_cents", "'x', 100000001"),
    };

    expect(outcomes).toEqual({ atLimit: OK, overLimit: CHECK_VIOLATION });
  });

  it("refuse une priorité hors high|medium|someday, la priorité par défaut est medium", async () => {
    const outcomes = {
      urgent: await insert("title, priority", "'x', 'urgent'"),
      empty: await insert("title, priority", "'x', ''"),
      high: await insert("title, priority", "'x', 'high'"),
      someday: await insert("title, priority", "'x', 'someday'"),
    };
    const defaulted = await asUser(f.userA, async (db) => {
      await db.query(
        "insert into wishlist_items (workspace_id, category_id, title) values ($1, $2, 'défaut')",
        [f.workspaceA, l.wishCategoryA],
      );
      return (
        await db.query(
          "select priority from wishlist_items where workspace_id = $1 and title = 'défaut'",
          [f.workspaceA],
        )
      ).rows;
    });

    expect(outcomes).toEqual({
      urgent: CHECK_VIOLATION,
      empty: CHECK_VIOLATION,
      high: OK,
      someday: OK,
    });
    expect(defaulted).toEqual([{ priority: "medium" }]);
  });

  it("refuse un titre vide ou de plus de 120 caractères, accepte 120", async () => {
    const outcomes = {
      blank: await insert("title", "$3", ["   "]),
      long: await insert("title", "$3", ["x".repeat(121)]),
      max: await insert("title", "$3", ["x".repeat(120)]),
    };

    expect(outcomes).toEqual({
      blank: CHECK_VIOLATION,
      long: CHECK_VIOLATION,
      max: OK,
    });
  });

  it("n'accepte que des liens https de 2048 caractères au plus, en lien comme en image", async () => {
    const attempt = (column: string, value: string) =>
      insert(`title, ${column}`, "'x', $3", [value]);
    const long = `https://example.test/${"a".repeat(2048)}`;

    const outcomes = {
      http: await attempt("url", "http://example.test/a"),
      javascript: await attempt("url", "javascript:alert(1)"),
      data: await attempt("image_url", "data:image/png;base64,AAAA"),
      long: await attempt("url", long),
      https: await attempt("url", "https://example.test/a"),
      image: await attempt("image_url", "https://example.test/a.png"),
    };

    expect(outcomes).toEqual({
      http: CHECK_VIOLATION,
      javascript: CHECK_VIOLATION,
      data: CHECK_VIOLATION,
      long: CHECK_VIOLATION,
      https: OK,
      image: OK,
    });
  });

  it("refuse une catégorie de la bucket list, ou un kind posé à la main", async () => {
    const outcomes = {
      bucketCategory: await outcome(
        asUser(f.userA, (db) =>
          db.query(
            "insert into wishlist_items (workspace_id, category_id, title) values ($1, $2, 'x')",
            [f.workspaceA, l.bucketCategoryA],
          ),
        ),
      ),
      kindByHand: await outcome(
        asUser(f.userA, (db) =>
          db.query(
            "insert into wishlist_items (workspace_id, category_id, title, kind) values ($1, $2, 'x', 'bucket')",
            [f.workspaceA, l.bucketCategoryA],
          ),
        ),
      ),
    };

    expect(outcomes).toEqual({
      bucketCategory: FOREIGN_KEY_VIOLATION,
      kindByHand: GRANT_REFUSAL,
    });
  });

  it("refuse de déplacer un souhait vers une catégorie de la bucket list", async () => {
    const move = asUser(f.userA, (db) =>
      db.query("update wishlist_items set category_id = $2 where id = $1", [
        l.wishItemA,
        l.bucketCategoryA,
      ]),
    );

    expect(await outcome(move)).toBe(FOREIGN_KEY_VIOLATION);
  });
});

describe("bucket_items : contraintes", () => {
  const insert = (columns: string, values: string, params: unknown[] = []) =>
    outcome(
      asUser(f.userA, (db) =>
        db.query(
          `insert into bucket_items (workspace_id, category_id, ${columns}) values ($1, $2, ${values})`,
          [f.workspaceA, l.bucketCategoryA, ...params],
        ),
      ),
    );

  it("refuse un titre vide ou de plus de 120 caractères, accepte 120", async () => {
    const outcomes = {
      blank: await insert("title", "$3", [" "]),
      long: await insert("title", "$3", ["x".repeat(121)]),
      max: await insert("title", "$3", ["x".repeat(120)]),
    };

    expect(outcomes).toEqual({
      blank: CHECK_VIOLATION,
      long: CHECK_VIOLATION,
      max: OK,
    });
  });

  it("accepte une date passée, future ou absente", async () => {
    const outcomes = {
      past: await insert("title, due_on", "'x', '2001-01-01'"),
      future: await insert("title, due_on", "'x', '2099-12-31'"),
      none: await insert("title", "'x'"),
    };

    expect(outcomes).toEqual({ past: OK, future: OK, none: OK });
  });

  it("refuse une catégorie de la wishlist, ou un kind posé à la main", async () => {
    const outcomes = {
      wishCategory: await outcome(
        asUser(f.userA, (db) =>
          db.query(
            "insert into bucket_items (workspace_id, category_id, title) values ($1, $2, 'x')",
            [f.workspaceA, l.wishCategoryA],
          ),
        ),
      ),
      kindByHand: await insert("title, kind", "'x', 'bucket'"),
    };

    expect(outcomes).toEqual({
      wishCategory: FOREIGN_KEY_VIOLATION,
      kindByHand: GRANT_REFUSAL,
    });
  });

  it("refuse la catégorie d'un autre workspace", async () => {
    const insertForeign = asUser(f.userAB, (db) =>
      db.query(
        "insert into bucket_items (workspace_id, category_id, title) values ($1, $2, 'x')",
        [f.workspaceA, l.bucketCategoryB],
      ),
    );

    expect(await outcome(insertForeign)).toBe(FOREIGN_KEY_VIOLATION);
  });
});
