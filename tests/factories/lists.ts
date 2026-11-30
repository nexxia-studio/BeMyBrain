import { randomUUID } from "node:crypto";

import { Pool } from "@neondatabase/serverless";

import type { CoreFixture } from "./core";

// Catégories, souhaits et éléments de bucket list des tests d'isolation, dans les deux workspaces d'une
// CoreFixture. Insérés avec le rôle propriétaire (DATABASE_TEST_URL, contourne la RLS). Supprimés par
// deleteListsFixture (éléments avant catégories : clés étrangères), à appeler AVANT deleteCoreFixture.

export type ListsFixture = {
  /** catégories de A : wishlist (clé de base « tech »), bucket (clé « other ») */
  wishCategoryA: string;
  bucketCategoryA: string;
  wishCategoryB: string;
  bucketCategoryB: string;
  wishItemA: string;
  bucketItemA: string;
  wishItemB: string;
  bucketItemB: string;
};

/** Identifiants générés avant toute insertion, comme newCoreFixture. */
export function newListsFixture(): ListsFixture {
  return {
    wishCategoryA: randomUUID(),
    bucketCategoryA: randomUUID(),
    wishCategoryB: randomUUID(),
    bucketCategoryB: randomUUID(),
    wishItemA: randomUUID(),
    bucketItemA: randomUUID(),
    wishItemB: randomUUID(),
    bucketItemB: randomUUID(),
  };
}

export async function insertListsFixture(
  owner: Pool,
  core: CoreFixture,
  l: ListsFixture,
): Promise<void> {
  await owner.query(
    `insert into list_categories (id, workspace_id, kind, key, name, position) values
       ($1, $2, 'wishlist', 'tech', null, 0),
       ($3, $2, 'bucket', 'other', null, 0),
       ($4, $5, 'wishlist', 'tech', null, 0),
       ($6, $5, 'bucket', 'other', null, 0)`,
    [
      l.wishCategoryA,
      core.workspaceA,
      l.bucketCategoryA,
      l.wishCategoryB,
      core.workspaceB,
      l.bucketCategoryB,
    ],
  );
  await owner.query(
    `insert into wishlist_items (id, workspace_id, title, price_cents, category_id) values
       ($1, $2, 'Casque', 12900, $3), ($4, $5, 'Clavier', 5000, $6)`,
    [
      l.wishItemA,
      core.workspaceA,
      l.wishCategoryA,
      l.wishItemB,
      core.workspaceB,
      l.wishCategoryB,
    ],
  );
  await owner.query(
    `insert into bucket_items (id, workspace_id, title, category_id) values
       ($1, $2, 'Aurores boréales', $3), ($4, $5, 'Marathon', $6)`,
    [
      l.bucketItemA,
      core.workspaceA,
      l.bucketCategoryA,
      l.bucketItemB,
      core.workspaceB,
      l.bucketCategoryB,
    ],
  );
}

export async function deleteListsFixture(
  owner: Pool,
  core: CoreFixture,
): Promise<void> {
  const ids = [core.workspaceA, core.workspaceB];
  for (const table of ["wishlist_items", "bucket_items", "list_categories"]) {
    await owner.query(`delete from ${table} where workspace_id = any($1)`, [
      ids,
    ]);
  }
}
