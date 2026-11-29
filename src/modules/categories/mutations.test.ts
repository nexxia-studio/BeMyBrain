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
import { BASE_CATEGORY_KEYS } from "./base";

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

const keysOf = async (workspace: string, kind: "wishlist" | "bucket") =>
  (await rowsOf(workspace, kind)).map((r) => r.key).sort();

describe("ensureBaseCategories", () => {
  it("pose le jeu de base de la liste, une seule fois, même après deux appels", async () => {
    await db.asUser(f.userA, (tx) =>
      ensureBaseCategories(f.workspaceA, "wishlist", tx),
    );
    await db.asUser(f.userA, (tx) =>
      ensureBaseCategories(f.workspaceA, "wishlist", tx),
    );

    expect(await keysOf(f.workspaceA, "wishlist")).toEqual(
      [...BASE_CATEGORY_KEYS.wishlist].sort(),
    );
  });

  it("ne duplique pas une catégorie de base déjà présente (« tech » de la fixture garde son id)", async () => {
    await db.asUser(f.userA, (tx) =>
      ensureBaseCategories(f.workspaceA, "wishlist", tx),
    );

    const tech = (await rowsOf(f.workspaceA, "wishlist")).filter(
      (r) => r.key === "tech",
    );
    expect(tech.map((r) => r.id)).toEqual([l.wishCategoryA]);
  });

  it("deux appels simultanés laissent une seule fois chaque catégorie", async () => {
    await Promise.all([
      db.asUser(f.userA, (tx) =>
        ensureBaseCategories(f.workspaceA, "bucket", tx),
      ),
      db.asUser(f.userA2, (tx) =>
        ensureBaseCategories(f.workspaceA, "bucket", tx),
      ),
    ]);

    expect(await keysOf(f.workspaceA, "bucket")).toEqual(
      [...BASE_CATEGORY_KEYS.bucket].sort(),
    );
  });

  it("range le jeu de base dans l'ordre de la spec, « Autre » en dernier", async () => {
    await db.asUser(f.userA, (tx) =>
      ensureBaseCategories(f.workspaceA, "wishlist", tx),
    );

    const rows = await rowsOf(f.workspaceA, "wishlist");

    expect(rows.map((r) => r.key)).toEqual([...BASE_CATEGORY_KEYS.wishlist]);
  });

  it("ne touche pas à l'autre liste ni à l'autre workspace", async () => {
    const before = await rowsOf(f.workspaceB, "wishlist");

    await db.asUser(f.userA, (tx) =>
      ensureBaseCategories(f.workspaceA, "wishlist", tx),
    );

    expect(await rowsOf(f.workspaceB, "wishlist")).toEqual(before);
  });
});

describe("saveCategory : création", () => {
  it("crée une catégorie d'Antoine : nom posé, clé NULL, après la dernière position", async () => {
    await db.asUser(f.userA, (tx) =>
      ensureBaseCategories(f.workspaceA, "wishlist", tx),
    );
    const maxBefore = Math.max(
      ...(await rowsOf(f.workspaceA, "wishlist")).map((r) => r.position),
    );

    const created = await db.asUser(f.userA, (tx) =>
      saveCategory(
        f.workspaceA,
        { kind: "wishlist", name: "  Jeux   vidéo " },
        tx,
      ),
    );

    expect(created).toMatchObject({
      kind: "wishlist",
      key: null,
      name: "Jeux vidéo",
      position: maxBefore + 1,
    });
    const row = (await rowsOf(f.workspaceA, "wishlist")).find(
      (r) => r.id === created.id,
    );
    expect(row).toMatchObject({ key: null, name: "Jeux vidéo" });
  });

  it("refuse `key` en paramètre : rien n'est écrit", async () => {
    const before = await rowsOf(f.workspaceA, "wishlist");

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        saveCategory(
          f.workspaceA,
          { kind: "wishlist", name: "Piège", key: "other" } as never,
          tx,
        ),
      ),
    );

    expect(code).toBe("invalid_params");
    expect(await rowsOf(f.workspaceA, "wishlist")).toEqual(before);
  });

  it("refuse un nom de 41 caractères et un nom à caractère invisible", async () => {
    const long = await codeOf(
      db.asUser(f.userA, (tx) =>
        saveCategory(
          f.workspaceA,
          { kind: "wishlist", name: "a".repeat(41) },
          tx,
        ),
      ),
    );
    const hidden = await codeOf(
      db.asUser(f.userA, (tx) =>
        saveCategory(f.workspaceA, { kind: "wishlist", name: "a​b" }, tx),
      ),
    );

    expect(long).toBe("label_too_long");
    expect(hidden).toBe("invalid_params");
  });
});

describe("saveCategory : renommage", () => {
  it("une catégorie de base renommée garde sa clé et son nom est figé", async () => {
    const renamed = await db.asUser(f.userA, (tx) =>
      saveCategory(
        f.workspaceA,
        { id: l.wishCategoryA, kind: "wishlist", name: "Gadgets" },
        tx,
      ),
    );

    expect(renamed).toMatchObject({ key: "tech", name: "Gadgets" });
    const row = (await rowsOf(f.workspaceA, "wishlist")).find(
      (r) => r.id === l.wishCategoryA,
    );
    expect(row).toMatchObject({ key: "tech", name: "Gadgets" });
  });

  it("name null rend une catégorie de base à sa traduction", async () => {
    await owner.query(
      `update list_categories set name = 'Gadgets' where id = $1`,
      [l.wishCategoryA],
    );

    const reset = await db.asUser(f.userA, (tx) =>
      saveCategory(
        f.workspaceA,
        { id: l.wishCategoryA, kind: "wishlist", name: null },
        tx,
      ),
    );

    expect(reset).toMatchObject({ key: "tech", name: null });
  });

  it("name null sur une catégorie d'Antoine : label_required, nom conservé", async () => {
    const created = await db.asUser(f.userA, (tx) =>
      saveCategory(f.workspaceA, { kind: "bucket", name: "Zen" }, tx),
    );

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        saveCategory(
          f.workspaceA,
          { id: created.id, kind: "bucket", name: null },
          tx,
        ),
      ),
    );

    expect(code).toBe("label_required");
    const row = (await rowsOf(f.workspaceA, "bucket")).find(
      (r) => r.id === created.id,
    );
    expect(row?.name).toBe("Zen");
  });

  it("refuse un id inconnu ou d'une autre liste (category_not_found)", async () => {
    const unknown = await codeOf(
      db.asUser(f.userA, (tx) =>
        saveCategory(
          f.workspaceA,
          { id: crypto.randomUUID(), kind: "wishlist", name: "X" },
          tx,
        ),
      ),
    );
    const otherKind = await codeOf(
      db.asUser(f.userA, (tx) =>
        saveCategory(
          f.workspaceA,
          { id: l.bucketCategoryA, kind: "wishlist", name: "X" },
          tx,
        ),
      ),
    );

    expect(unknown).toBe("category_not_found");
    expect(otherKind).toBe("category_not_found");
  });
});

describe("removeCategory", () => {
  async function wishItemIn(category: string, title: string) {
    const { rows } = await owner.query<{ id: string }>(
      `insert into wishlist_items (workspace_id, title, category_id)
       values ($1, $2, $3) returning id`,
      [f.workspaceA, title, category],
    );
    return rows[0]!.id;
  }
  const categoryOfItem = async (table: string, id: string) =>
    (
      await owner.query<{ category_id: string }>(
        `select category_id from ${table} where id = $1`,
        [id],
      )
    ).rows[0]?.category_id;
  const otherOf = async (kind: "wishlist" | "bucket") =>
    (await rowsOf(f.workspaceA, kind)).find((r) => r.key === "other")!.id;

  it("supprimer une catégorie reclasse ses souhaits en « Autre »", async () => {
    const created = await db.asUser(f.userA, (tx) =>
      saveCategory(f.workspaceA, { kind: "wishlist", name: "Jeux" }, tx),
    );
    const itemId = await wishItemIn(created.id, "Zelda");

    await db.asUser(f.userA, (tx) =>
      removeCategory(f.workspaceA, "wishlist", created.id, tx),
    );

    expect(await categoryOfItem("wishlist_items", itemId)).toBe(
      await otherOf("wishlist"),
    );
    expect(
      (await rowsOf(f.workspaceA, "wishlist")).map((r) => r.id),
    ).not.toContain(created.id);
  });

  it("supprimer une catégorie de la bucket list reclasse ses éléments en « Autre » de la bucket list", async () => {
    const created = await db.asUser(f.userA, (tx) =>
      saveCategory(f.workspaceA, { kind: "bucket", name: "Zen" }, tx),
    );
    const { rows } = await owner.query<{ id: string }>(
      `insert into bucket_items (workspace_id, title, category_id)
       values ($1, 'Méditer', $2) returning id`,
      [f.workspaceA, created.id],
    );

    await db.asUser(f.userA, (tx) =>
      removeCategory(f.workspaceA, "bucket", created.id, tx),
    );

    expect(await categoryOfItem("bucket_items", rows[0]!.id)).toBe(
      await otherOf("bucket"),
    );
  });

  it("pose « Autre » si le jeu de base n'existe pas encore, puis y reclasse", async () => {
    await owner.query(
      `delete from list_categories where workspace_id = $1 and kind = 'wishlist' and key = 'other'`,
      [f.workspaceA],
    );
    const created = await db.asUser(f.userA, (tx) =>
      saveCategory(f.workspaceA, { kind: "wishlist", name: "Jeux 2" }, tx),
    );
    const itemId = await wishItemIn(created.id, "Mario");

    await db.asUser(f.userA, (tx) =>
      removeCategory(f.workspaceA, "wishlist", created.id, tx),
    );

    expect(await categoryOfItem("wishlist_items", itemId)).toBe(
      await otherOf("wishlist"),
    );
  });

  it("« Autre » ne se supprime pas (other_protected), ses éléments restent", async () => {
    await db.asUser(f.userA, (tx) =>
      ensureBaseCategories(f.workspaceA, "wishlist", tx),
    );
    const other = await otherOf("wishlist");
    const itemId = await wishItemIn(other, "Divers");

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        removeCategory(f.workspaceA, "wishlist", other, tx),
      ),
    );

    expect(code).toBe("other_protected");
    expect(await categoryOfItem("wishlist_items", itemId)).toBe(other);
  });

  it("la base refuse aussi : un DELETE direct d'« Autre » par app_backend ne supprime rien", async () => {
    const other = await otherOf("bucket");

    const deleted = await db.asUser(f.userA, (tx) =>
      tx.execute(
        sql`delete from list_categories where id = ${other}::uuid returning id`,
      ),
    );

    expect(deleted.rows).toHaveLength(0);
    expect((await rowsOf(f.workspaceA, "bucket")).map((r) => r.id)).toContain(
      other,
    );
  });

  it("refuse une catégorie inconnue, ou d'une autre liste (category_not_found)", async () => {
    const unknown = await codeOf(
      db.asUser(f.userA, (tx) =>
        removeCategory(f.workspaceA, "wishlist", crypto.randomUUID(), tx),
      ),
    );
    const otherKind = await codeOf(
      db.asUser(f.userA, (tx) =>
        removeCategory(f.workspaceA, "wishlist", l.bucketCategoryA, tx),
      ),
    );

    expect(unknown).toBe("category_not_found");
    expect(otherKind).toBe("category_not_found");
  });
});
