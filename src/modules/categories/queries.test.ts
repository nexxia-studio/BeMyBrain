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

import { getCategory, listCategoriesOf } from "./queries";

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

describe("listCategoriesOf", () => {
  it("rend les catégories de la liste demandée, sans celles de l'autre liste", async () => {
    const wishlist = await db.asUser(f.userA, (tx) =>
      listCategoriesOf(f.workspaceA, "wishlist", tx),
    );
    const bucket = await db.asUser(f.userA, (tx) =>
      listCategoriesOf(f.workspaceA, "bucket", tx),
    );

    expect(wishlist.map((c) => c.id)).toEqual([l.wishCategoryA]);
    expect(bucket.map((c) => c.id)).toEqual([l.bucketCategoryA]);
  });

  it("rend la clé et un nom NULL pour une catégorie de base non renommée", async () => {
    const [category] = await db.asUser(f.userA, (tx) =>
      listCategoriesOf(f.workspaceA, "wishlist", tx),
    );

    expect(category).toMatchObject({
      key: "tech",
      name: null,
      kind: "wishlist",
    });
  });

  it("trie par position puis id, et rend le nom d'une catégorie renommée", async () => {
    await owner.query(
      `insert into list_categories (workspace_id, kind, name, position) values
         ($1, 'wishlist', 'Zéro', 5), ($1, 'wishlist', 'Un', 1)`,
      [f.workspaceA],
    );
    await owner.query(
      `update list_categories set name = 'Gadgets' where id = $1`,
      [l.wishCategoryA],
    );

    const categories = await db.asUser(f.userA, (tx) =>
      listCategoriesOf(f.workspaceA, "wishlist", tx),
    );

    expect(categories.map((c) => c.name)).toEqual(["Gadgets", "Un", "Zéro"]);
    expect(categories.map((c) => c.position)).toEqual([0, 1, 5]);
  });

  it("n'écrit rien : une lecture ne pose pas les catégories de base", async () => {
    await db.asUser(f.userA, (tx) =>
      listCategoriesOf(f.workspaceA, "bucket", tx),
    );

    expect(await rowsOf(f.workspaceA, "bucket")).toHaveLength(1);
  });

  it("refuse un workspace qui n'est pas un uuid et un kind inconnu, sans requête", async () => {
    const badWorkspace = await codeOf(
      db.asUser(f.userA, (tx) =>
        listCategoriesOf("pas-un-uuid", "wishlist", tx),
      ),
    );
    const badKind = await codeOf(
      db.asUser(f.userA, (tx) =>
        listCategoriesOf(f.workspaceA, "shopping" as "wishlist", tx),
      ),
    );

    expect(badWorkspace).toBe("invalid_params");
    expect(badKind).toBe("invalid_params");
  });
});

describe("getCategory", () => {
  it("refuse un id qui n'est pas un uuid, sans requête", async () => {
    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        getCategory(f.workspaceA, "wishlist", "pas-un-uuid", tx),
      ),
    );

    expect(code).toBe("invalid_params");
  });

  it("rend la catégorie du workspace, null pour un kind qui ne correspond pas", async () => {
    const found = await db.asUser(f.userA, (tx) =>
      getCategory(f.workspaceA, "bucket", l.bucketCategoryA, tx),
    );
    const wrongKind = await db.asUser(f.userA, (tx) =>
      getCategory(f.workspaceA, "wishlist", l.bucketCategoryA, tx),
    );

    expect(found?.key).toBe("other");
    expect(wrongKind).toBeNull();
  });
});
