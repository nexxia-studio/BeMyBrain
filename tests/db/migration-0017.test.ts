// @vitest-environment node
import { afterAll, describe, expect, it } from "vitest";

import { errorTag } from "../factories/error-tag";
import { createTestPool } from "../factories/pool";
import { tagged } from "../factories/refusal";
import { randomUUID } from "node:crypto";

// Migration 0017 (colonne brand des souhaits) lue dans le catalogue Postgres.
// Exige 0017 appliquée : rouge en local tant qu'elle ne l'est pas (jamais avant la fusion de sa PR),
// verte sur la base éphémère de la CI.

const ownerUrl = process.env.DATABASE_TEST_URL;
if (!ownerUrl) {
  throw new Error(
    "tests/db/migration-0017.test.ts : DATABASE_TEST_URL requise (branche Neon test). Voir .env.example.",
  );
}

const owner = createTestPool(ownerUrl, { max: 1 });
afterAll(() => owner.end());

// Colonnes de wishlist_items avec droit d'écriture pour app_backend, état de 0016 (sans brand).
const INSERT_0016 = [
  "category_id",
  "image_url",
  "price_cents",
  "priority",
  "purchased_at",
  "title",
  "url",
  "workspace_id",
];
const UPDATE_0016 = [
  "category_id",
  "image_url",
  "price_cents",
  "priority",
  "purchased_at",
  "title",
  "url",
];

async function columnsWithPrivilege(
  grantee: string,
  privilege: "INSERT" | "UPDATE" | "SELECT" | "REFERENCES",
): Promise<string[]> {
  const result = await tagged(
    owner.query(
      `select column_name from information_schema.column_privileges
       where table_schema = 'public' and table_name = 'wishlist_items'
         and grantee = $1 and privilege_type = $2
       order by column_name`,
      [grantee, privilege],
    ),
  );
  return result.rows.map((row) => row.column_name as string);
}

describe("migration 0017 : colonne brand de wishlist_items", () => {
  it("brand est un text nullable", async () => {
    const result = await tagged(
      owner.query(
        `select data_type, is_nullable from information_schema.columns
         where table_schema = 'public' and table_name = 'wishlist_items' and column_name = 'brand'`,
      ),
    );

    expect(result.rows).toEqual([{ data_type: "text", is_nullable: "YES" }]);
  });

  it("le CHECK wishlist_items_brand_check a la forme attendue dans le catalogue", async () => {
    const result = await tagged(
      owner.query(
        `select pg_get_constraintdef(oid) as def from pg_constraint
         where conname = 'wishlist_items_brand_check' and contype = 'c'
           and connamespace = 'public'::regnamespace`,
      ),
    );

    expect(result.rows).toEqual([
      {
        def: "CHECK (((brand IS NULL) OR ((char_length(brand) <= 60) AND (char_length(btrim(brand)) >= 1))))",
      },
    ]);
  });

  it("la base refuse '', '  ', 61 caractères et une valeur brute de plus de 60 caractères (23514), accepte 60 caractères et NULL", async () => {
    const client = await tagged(owner.connect());
    const outcomes: Record<string, string> = {};
    const workspace = randomUUID();
    const category = randomUUID();
    try {
      await tagged(client.query("begin"));
      await tagged(
        client.query("insert into workspaces (id, name) values ($1, $2)", [
          workspace,
          `test-brand-${workspace.slice(0, 8)}`,
        ]),
      );
      await tagged(
        client.query(
          `insert into list_categories (id, workspace_id, kind, key, name, position)
           values ($1, $2, 'wishlist', 'tech', null, 0)`,
          [category, workspace],
        ),
      );
      const cases: Array<[string, string | null]> = [
        ["vide", ""],
        ["espaces", "  "],
        ["61", "a".repeat(61)],
        ["a puis 60 espaces", `a${" ".repeat(60)}`],
        ["60", "a".repeat(60)],
        ["null", null],
      ];
      for (const [label, brand] of cases) {
        await tagged(client.query("savepoint attempt"));
        try {
          await client.query(
            `insert into wishlist_items (workspace_id, title, category_id, brand)
             values ($1, 'Test', $2, $3)`,
            [workspace, category, brand],
          );
          outcomes[label] = "ok";
        } catch (error) {
          outcomes[label] = errorTag(error);
          await tagged(client.query("rollback to savepoint attempt"));
        }
      }
    } finally {
      try {
        await client.query("rollback");
      } catch {
        // la connexion peut être déjà coupée : l'erreur d'origine reste celle qui compte
      }
      client.release();
    }

    expect(outcomes).toEqual({
      vide: "23514",
      espaces: "23514",
      "61": "23514",
      "a puis 60 espaces": "23514",
      "60": "ok",
      null: "ok",
    });
  });

  it("app_backend gagne INSERT et UPDATE sur brand, rien d'autre ne change", async () => {
    expect(await columnsWithPrivilege("app_backend", "INSERT")).toEqual(
      [...INSERT_0016, "brand"].sort(),
    );
    expect(await columnsWithPrivilege("app_backend", "UPDATE")).toEqual(
      [...UPDATE_0016, "brand"].sort(),
    );
  });

  it("app_backend n'a ni TRUNCATE, ni REFERENCES, ni TRIGGER, ni écriture sur toute la table", async () => {
    const result = await tagged(
      owner.query(
        `select
           has_table_privilege('app_backend', 'public.wishlist_items', 'TRUNCATE') as truncate_right,
           has_table_privilege('app_backend', 'public.wishlist_items', 'REFERENCES') as references_right,
           has_table_privilege('app_backend', 'public.wishlist_items', 'TRIGGER') as trigger_right,
           has_table_privilege('app_backend', 'public.wishlist_items', 'INSERT') as insert_table,
           has_table_privilege('app_backend', 'public.wishlist_items', 'UPDATE') as update_table`,
      ),
    );

    expect(result.rows).toEqual([
      {
        truncate_right: false,
        references_right: false,
        trigger_right: false,
        insert_table: false,
        update_table: false,
      },
    ]);
    expect(await columnsWithPrivilege("app_backend", "REFERENCES")).toEqual([]);
  });

  it("app_backend lit brand, et PUBLIC n'a aucun droit sur la colonne", async () => {
    const result = await tagged(
      owner.query(
        `select
           has_column_privilege('app_backend', 'public.wishlist_items', 'brand', 'SELECT') as sel,
           has_column_privilege('public', 'public.wishlist_items', 'brand', 'INSERT,UPDATE') as pub`,
      ),
    );

    expect(result.rows).toEqual([{ sel: true, pub: false }]);
  });

  it("app_guest n'a aucun droit sur brand", async () => {
    const role = await tagged(
      owner.query("select 1 from pg_roles where rolname = 'app_guest'"),
    );
    expect(role.rows).toHaveLength(1);

    const result = await tagged(
      owner.query(
        `select has_column_privilege('app_guest', 'public.wishlist_items', 'brand', 'SELECT,INSERT,UPDATE') as any_right`,
      ),
    );

    expect(result.rows).toEqual([{ any_right: false }]);
  });

  it("la RLS reste activée avec une policy par verbe", async () => {
    const rls = await tagged(
      owner.query(
        "select relrowsecurity from pg_class where oid = 'public.wishlist_items'::regclass",
      ),
    );
    const result = await tagged(
      owner.query(
        `select cmd from pg_policies
         where schemaname = 'public' and tablename = 'wishlist_items' order by cmd`,
      ),
    );

    expect(rls.rows).toEqual([{ relrowsecurity: true }]);
    expect(result.rows.map((row) => row.cmd)).toEqual([
      "DELETE",
      "INSERT",
      "SELECT",
      "UPDATE",
    ]);
  });
});
