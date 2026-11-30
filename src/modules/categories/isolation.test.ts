// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestUserDb } from "../../../tests/factories/as-user";
import {
  createOwnerPool,
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../../../tests/factories/core";
import { errorTag } from "../../../tests/factories/error-tag";
import {
  deleteListsFixture,
  insertListsFixture,
  newListsFixture,
} from "../../../tests/factories/lists";

import { sql } from "drizzle-orm";

import {
  ensureBaseCategories,
  removeCategory,
  saveCategory,
} from "./mutations";
import { getCategory, listCategoriesOf } from "./queries";
// Isolation du module categories (constitution 5) contre la branche Neon test : withUserDb réel en rôle
// app_backend, un utilisateur du workspace A qui vise le workspace B. Rien n'est lu ni écrit.

// Délai propre aux tests base de ce fichier (la base éphémère de la CI est environ cinq fois plus lente).
vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = createOwnerPool(ownerUrl);
const db = createTestUserDb(backendUrl);
const f = newCoreFixture();
const l = newListsFixture();

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => errorTag(e),
  );

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  await insertListsFixture(owner, f, l);
});

afterAll(async () => {
  try {
    await deleteListsFixture(owner, f);
    await deleteCoreFixture(owner, f);
  } finally {
    await Promise.all([owner.end(), db.end()]);
  }
});

async function rowsOf(workspace: string, kind: string) {
  const { rows } = await owner.query<{
    id: string;
    key: string | null;
    name: string | null;
    position: number;
  }>(
    `select id, key, name, position from list_categories
     where workspace_id = $1 and kind = $2 order by position, id`,
    [workspace, kind],
  );
  return rows;
}

const snapshotB = async () => ({
  wishlist: await rowsOf(f.workspaceB, "wishlist"),
  bucket: await rowsOf(f.workspaceB, "bucket"),
});

describe("lectures croisées", () => {
  it("userA ne lit aucune catégorie du workspace B", async () => {
    const wishlist = await db.asUser(f.userA, (tx) =>
      listCategoriesOf(f.workspaceB, "wishlist", tx),
    );
    const bucket = await db.asUser(f.userA, (tx) =>
      listCategoriesOf(f.workspaceB, "bucket", tx),
    );

    expect(wishlist).toEqual([]);
    expect(bucket).toEqual([]);
  });

  it("userA ne lit pas une catégorie de B par son id, avec le workspace de A ou celui de B", async () => {
    const viaA = await db.asUser(f.userA, (tx) =>
      getCategory(f.workspaceA, "wishlist", l.wishCategoryB, tx),
    );
    const viaB = await db.asUser(f.userA, (tx) =>
      getCategory(f.workspaceB, "wishlist", l.wishCategoryB, tx),
    );

    expect(viaA).toBeNull();
    expect(viaB).toBeNull();
  });

  it("userA ne voit que ses catégories", async () => {
    const wishlist = await db.asUser(f.userA, (tx) =>
      listCategoriesOf(f.workspaceA, "wishlist", tx),
    );

    expect(wishlist.map((c) => c.id)).toContain(l.wishCategoryA);
    expect(wishlist.map((c) => c.id)).not.toContain(l.wishCategoryB);
  });
});

describe("écritures croisées", () => {
  it("userA ne pose pas les catégories de base chez B (refus de la base)", async () => {
    const before = await snapshotB();

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        ensureBaseCategories(f.workspaceB, "bucket", tx),
      ),
    );

    expect(code).not.toBe("ok");
    expect(await snapshotB()).toEqual(before);
  });

  it("userA ne crée pas de catégorie chez B", async () => {
    const before = await snapshotB();

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        saveCategory(f.workspaceB, { kind: "wishlist", name: "Intrus" }, tx),
      ),
    );

    expect(code).not.toBe("ok");
    expect(await snapshotB()).toEqual(before);
  });

  it("userA ne renomme pas une catégorie de B", async () => {
    const before = await snapshotB();

    const viaB = await codeOf(
      db.asUser(f.userA, (tx) =>
        saveCategory(
          f.workspaceB,
          { id: l.wishCategoryB, kind: "wishlist", name: "Piraté" },
          tx,
        ),
      ),
    );
    const viaA = await codeOf(
      db.asUser(f.userA, (tx) =>
        saveCategory(
          f.workspaceA,
          { id: l.wishCategoryB, kind: "wishlist", name: "Piraté" },
          tx,
        ),
      ),
    );

    expect(viaB).toBe("category_not_found");
    expect(viaA).toBe("category_not_found");
    expect(await snapshotB()).toEqual(before);
  });

  it("userA ne supprime pas une catégorie de B, ses souhaits restent à leur place", async () => {
    const before = await snapshotB();

    const viaB = await codeOf(
      db.asUser(f.userA, (tx) =>
        removeCategory(f.workspaceB, "wishlist", l.wishCategoryB, tx),
      ),
    );
    const viaA = await codeOf(
      db.asUser(f.userA, (tx) =>
        removeCategory(f.workspaceA, "wishlist", l.wishCategoryB, tx),
      ),
    );

    expect(viaB).toBe("category_not_found");
    expect(viaA).toBe("category_not_found");
    expect(await snapshotB()).toEqual(before);
    const { rows } = await owner.query(
      `select category_id from wishlist_items where id = $1`,
      [l.wishItemB],
    );
    expect(rows[0]?.category_id).toBe(l.wishCategoryB);
  });

  it("sans filtre applicatif, la base refuse à app_backend de lire, modifier ou supprimer une ligne de B", async () => {
    const before = await snapshotB();

    const result = await db.asUser(f.userA, async (tx) => {
      const read = await tx.execute(
        sql`select id from list_categories where workspace_id = ${f.workspaceB}::uuid`,
      );
      const update = await tx.execute(
        sql`update list_categories set name = 'x' where workspace_id = ${f.workspaceB}::uuid returning id`,
      );
      const del = await tx.execute(
        sql`delete from list_categories where workspace_id = ${f.workspaceB}::uuid returning id`,
      );
      return [read.rows.length, update.rows.length, del.rows.length];
    });

    expect(result).toEqual([0, 0, 0]);
    expect(await snapshotB()).toEqual(before);
  });

  it("refuse un workspace qui n'est pas un uuid, sans requête", async () => {
    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        ensureBaseCategories("x' or '1'='1", "wishlist", tx),
      ),
    );

    expect(code).toBe("invalid_params");
  });
});
