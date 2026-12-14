// @vitest-environment node
import { Pool } from "@neondatabase/serverless";
import { afterAll, describe, expect, it } from "vitest";

import { tagged } from "../factories/refusal";

// Migration 0017 (colonne brand des souhaits) lue dans le catalogue Postgres.
// Exige 0017 appliquée : rouge en local tant qu'elle ne l'est pas (jamais avant la fusion de sa PR),
// verte sur la base éphémère de la CI.

const ownerUrl = process.env.DATABASE_TEST_URL;
if (!ownerUrl) {
  throw new Error(
    "tests/db/migration-0017.test.ts : DATABASE_TEST_URL requise (branche Neon test). Voir .env.example.",
  );
}

const owner = new Pool({ connectionString: ownerUrl, max: 1 });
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
  privilege: "INSERT" | "UPDATE" | "SELECT",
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

  it("le CHECK wishlist_items_brand_check borne la marque à 1-60 caractères après btrim", async () => {
    const result = await tagged(
      owner.query(
        `select pg_get_constraintdef(oid) as def from pg_constraint
         where conname = 'wishlist_items_brand_check' and contype = 'c'
           and connamespace = 'public'::regnamespace`,
      ),
    );

    expect(result.rows).toHaveLength(1);
    const def = result.rows[0].def as string;
    expect(def).toMatch(/brand IS NULL/);
    expect(def).toContain("char_length");
    expect(def).toContain("btrim");
    expect(def).toMatch(/1\D+60/);
  });

  it("app_backend gagne INSERT et UPDATE sur brand, rien d'autre ne change", async () => {
    expect(await columnsWithPrivilege("app_backend", "INSERT")).toEqual(
      [...INSERT_0016, "brand"].sort(),
    );
    expect(await columnsWithPrivilege("app_backend", "UPDATE")).toEqual(
      [...UPDATE_0016, "brand"].sort(),
    );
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
    if (role.rows.length === 0) return;

    const result = await tagged(
      owner.query(
        `select has_column_privilege('app_guest', 'public.wishlist_items', 'brand', 'SELECT,INSERT,UPDATE') as any_right`,
      ),
    );

    expect(result.rows).toEqual([{ any_right: false }]);
  });

  it("la RLS reste activée avec une policy par verbe", async () => {
    const result = await tagged(
      owner.query(
        `select cmd from pg_policies
         where schemaname = 'public' and tablename = 'wishlist_items' order by cmd`,
      ),
    );

    expect(result.rows.map((row) => row.cmd)).toEqual([
      "DELETE",
      "INSERT",
      "SELECT",
      "UPDATE",
    ]);
  });
});
