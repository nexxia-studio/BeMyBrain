// @vitest-environment node
import { Pool } from "@neondatabase/serverless";
import { afterAll, describe, expect, it } from "vitest";

import { tagged } from "../factories/refusal";

// Migration 0016 (catégories, souhaits, bucket list) lue dans le catalogue Postgres, jamais dans le
// fichier SQL : drizzle-kit écrit les colonnes qualifiées, Postgres les rend autrement (gotcha CHECK).
// Exige 0016 appliquée : rouge en local tant qu'elle ne l'est pas (jamais avant la fusion de sa PR),
// verte sur la base éphémère de la CI.

const ownerUrl = process.env.DATABASE_TEST_URL;
if (!ownerUrl) {
  throw new Error(
    "tests/db/migration-0016.test.ts : DATABASE_TEST_URL requise (branche Neon test). Voir .env.example.",
  );
}

const owner = new Pool({ connectionString: ownerUrl, max: 1 });
afterAll(() => owner.end());

const TABLES = ["list_categories", "wishlist_items", "bucket_items"];

async function checkDefinition(constraint: string): Promise<string> {
  const result = await tagged(
    owner.query(
      `select pg_get_constraintdef(oid) as def from pg_constraint
       where conname = $1 and contype = 'c' and connamespace = 'public'::regnamespace`,
      [constraint],
    ),
  );
  expect(result.rows).toHaveLength(1);
  return result.rows[0].def as string;
}

/** Littéraux entre apostrophes d'une définition de CHECK, sans doublon, triés. */
function literals(definition: string): string[] {
  const found = [...definition.matchAll(/'([^']*)'/g)].map((m) => m[1]);
  return [...new Set(found)].sort();
}

describe("migration 0016 : le catalogue Postgres", () => {
  it.each([
    ["list_categories_kind_check", ["bucket", "wishlist"]],
    ["wishlist_items_priority_check", ["high", "medium", "someday"]],
    ["wishlist_items_kind_check", ["wishlist"]],
    ["bucket_items_kind_check", ["bucket"]],
  ])("le CHECK « %s » liste exactement %j", async (name, expected) => {
    const definition = await checkDefinition(name);

    expect(literals(definition)).toEqual(expected);
  });

  it("price_cents est un integer borné par un CHECK entre 0 et 100000000", async () => {
    const definition = await checkDefinition(
      "wishlist_items_price_cents_check",
    );
    const column = await tagged(
      owner.query(
        `select data_type from information_schema.columns
         where table_schema = 'public' and table_name = 'wishlist_items' and column_name = 'price_cents'`,
      ),
    );

    expect(definition).toMatch(/price_cents\W+>=\s*0/);
    expect(definition).toContain("100000000");
    expect(column.rows).toEqual([{ data_type: "integer" }]);
  });

  it.each([
    [
      "list_categories_label_check",
      /key IS NOT NULL\)? OR \(?name IS NOT NULL/,
    ],
    ["wishlist_items_url_check", /2048/],
    ["wishlist_items_image_url_check", /2048/],
  ])("le CHECK « %s » a la forme attendue", async (name, pattern) => {
    const definition = await checkDefinition(name);

    expect(definition).toMatch(pattern);
    if (name.includes("url")) expect(definition).toContain("https://%");
  });

  it.each([
    ["list_categories_name_check", 40],
    ["list_categories_key_check", 40],
    ["wishlist_items_title_check", 120],
    ["bucket_items_title_check", 120],
  ])("le CHECK « %s » borne le texte à %i caractères", async (name, max) => {
    const definition = await checkDefinition(name);

    expect(definition).toContain("char_length");
    expect(definition).toContain(String(max));
  });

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
    "%s a exactement une policy par verbe, jamais FOR ALL, toutes filtrées par l'appartenance",
    async (table) => {
      const result = await tagged(
        owner.query(
          `select cmd, qual, with_check from pg_policies
           where schemaname = 'public' and tablename = $1 order by cmd`,
          [table],
        ),
      );

      expect(result.rows.map((row) => row.cmd)).toEqual([
        "DELETE",
        "INSERT",
        "SELECT",
        "UPDATE",
      ]);
      for (const row of result.rows) {
        const expr = `${row.qual ?? ""}${row.with_check ?? ""}`;
        expect(expr).toContain("is_workspace_member");
        expect(expr).not.toMatch(/^\(?true\)?$/);
      }
    },
  );

  it.each(TABLES)("workspace_id est NOT NULL sur %s", async (table) => {
    const result = await tagged(
      owner.query(
        `select is_nullable from information_schema.columns
         where table_schema = 'public' and table_name = $1 and column_name = 'workspace_id'`,
        [table],
      ),
    );

    expect(result.rows).toEqual([{ is_nullable: "NO" }]);
  });

  it.each([
    ["wishlist_items", "wishlist_items_category_fk"],
    ["bucket_items", "bucket_items_category_fk"],
  ])(
    "la FK de catégorie de %s est composite (workspace_id, category_id, kind)",
    async (table, name) => {
      const result = await tagged(
        owner.query(
          `select a.attname from pg_constraint c
           join lateral unnest(c.conkey) with ordinality as k(attnum, ord) on true
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
           where c.conname = $1 and c.conrelid = ('public.' || $2)::regclass
           order by k.ord`,
          [name, table],
        ),
      );

      expect(result.rows.map((row) => row.attname)).toEqual([
        "workspace_id",
        "category_id",
        "kind",
      ]);
    },
  );

  it("une catégorie de base est unique par (workspace_id, kind, key)", async () => {
    const result = await tagged(
      owner.query(
        `select pg_get_constraintdef(oid) as def from pg_constraint
         where conname = 'list_categories_workspace_kind_key_unique' and contype = 'u'`,
      ),
    );

    expect(result.rows).toEqual([{ def: "UNIQUE (workspace_id, kind, key)" }]);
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

  // État courant du catalogue (0016 et suivantes) : 0017 ajoute brand aux colonnes modifiables des souhaits.
  it.each([
    ["list_categories", ["name", "position"]],
    [
      "wishlist_items",
      [
        "brand",
        "category_id",
        "image_url",
        "price_cents",
        "priority",
        "purchased_at",
        "title",
        "url",
      ],
    ],
    ["bucket_items", ["category_id", "done_at", "due_on", "title"]],
  ])(
    "app_backend ne modifie que les colonnes attendues de %s",
    async (table, columns) => {
      const result = await tagged(
        owner.query(
          `select column_name from information_schema.column_privileges
           where table_schema = 'public' and table_name = $1
             and grantee = 'app_backend' and privilege_type = 'UPDATE'
           order by column_name`,
          [table],
        ),
      );

      expect(result.rows.map((row) => row.column_name)).toEqual(columns);
    },
  );

  it.each(TABLES)(
    "app_backend peut lire et supprimer %s, rien n'est donné à PUBLIC",
    async (table) => {
      const result = await tagged(
        owner.query(
          `select
           has_table_privilege('app_backend', $1, 'SELECT') as sel,
           has_table_privilege('app_backend', $1, 'DELETE') as del,
           has_table_privilege('public', $1, 'SELECT') as pub`,
          [`public.${table}`],
        ),
      );

      expect(result.rows).toEqual([{ sel: true, del: true, pub: false }]);
    },
  );

  it.each(TABLES)("app_guest n'a aucun droit sur %s", async (table) => {
    const result = await tagged(
      owner.query(
        `select has_table_privilege('app_guest', $1, 'SELECT,INSERT,UPDATE,DELETE') as any_right`,
        [`public.${table}`],
      ),
    );

    expect(result.rows).toEqual([{ any_right: false }]);
  });
});
