// @vitest-environment node
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createTestUserDb } from "../../../tests/factories/as-user";
import {
  createOwnerPool,
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../../../tests/factories/core";
import { errorTag } from "../../../tests/factories/error-tag";
import { waitForLockWait } from "../../../tests/factories/lock-wait";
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

// Le workspace B sert aux tests du jeu de base : vidé avant chacun (souhaits d'abord, clés étrangères).
async function emptyB(kind: "wishlist" | "bucket") {
  const items = kind === "wishlist" ? "wishlist_items" : "bucket_items";
  await owner.query(`delete from ${items} where workspace_id = $1`, [
    f.workspaceB,
  ]);
  await owner.query(
    `delete from list_categories where workspace_id = $1 and kind = $2`,
    [f.workspaceB, kind],
  );
}

describe("ensureBaseCategories", () => {
  beforeEach(async () => {
    await emptyB("wishlist");
    await emptyB("bucket");
  });

  it("pose le jeu de base de la liste, une seule fois, même après deux appels", async () => {
    await db.asUser(f.userB, (tx) =>
      ensureBaseCategories(f.workspaceB, "wishlist", tx),
    );
    await db.asUser(f.userB, (tx) =>
      ensureBaseCategories(f.workspaceB, "wishlist", tx),
    );

    expect(await keysOf(f.workspaceB, "wishlist")).toEqual(
      [...BASE_CATEGORY_KEYS.wishlist].sort(),
    );
  });

  it("deux appels simultanés laissent une seule fois chaque catégorie", async () => {
    await Promise.all([
      db.asUser(f.userB, (tx) =>
        ensureBaseCategories(f.workspaceB, "bucket", tx),
      ),
      db.asUser(f.userB, (tx) =>
        ensureBaseCategories(f.workspaceB, "bucket", tx),
      ),
    ]);

    expect(await keysOf(f.workspaceB, "bucket")).toEqual(
      [...BASE_CATEGORY_KEYS.bucket].sort(),
    );
  });

  it("range le jeu de base dans l'ordre de la spec, « Autre » en dernier", async () => {
    await db.asUser(f.userB, (tx) =>
      ensureBaseCategories(f.workspaceB, "wishlist", tx),
    );

    const rows = await rowsOf(f.workspaceB, "wishlist");

    expect(rows.map((r) => r.key)).toEqual([...BASE_CATEGORY_KEYS.wishlist]);
  });

  it("une catégorie de base supprimée ne revient pas après un nouvel appel ni après la suppression d'une autre", async () => {
    await db.asUser(f.userB, (tx) =>
      ensureBaseCategories(f.workspaceB, "wishlist", tx),
    );
    const idOf = async (key: string) =>
      (await rowsOf(f.workspaceB, "wishlist")).find((r) => r.key === key)!.id;
    await db.asUser(f.userB, async (tx) =>
      removeCategory(f.workspaceB, "wishlist", await idOf("tech"), tx),
    );

    await db.asUser(f.userB, (tx) =>
      ensureBaseCategories(f.workspaceB, "wishlist", tx),
    );
    const afterEnsure = await keysOf(f.workspaceB, "wishlist");
    await db.asUser(f.userB, async (tx) =>
      removeCategory(f.workspaceB, "wishlist", await idOf("home"), tx),
    );
    const afterRemove = await keysOf(f.workspaceB, "wishlist");

    expect(afterEnsure).not.toContain("tech");
    expect(afterRemove).not.toContain("tech");
    expect(afterRemove).not.toContain("home");
    expect(afterRemove).toHaveLength(BASE_CATEGORY_KEYS.wishlist.length - 2);
  });

  it("sur une liste déjà garnie, ne rétablit que « Autre » si elle manque", async () => {
    await owner.query(
      `insert into list_categories (workspace_id, kind, name, position) values ($1, 'wishlist', 'Perso', 0)`,
      [f.workspaceB],
    );

    await db.asUser(f.userB, (tx) =>
      ensureBaseCategories(f.workspaceB, "wishlist", tx),
    );

    const rows = await rowsOf(f.workspaceB, "wishlist");
    expect(rows.map((r) => r.key).sort()).toEqual([null, "other"]);
    expect(rows.find((r) => r.key === "other")!.position).toBe(1);
  });

  it("ne touche pas à l'autre liste ni à l'autre workspace", async () => {
    const before = await rowsOf(f.workspaceA, "wishlist");

    await db.asUser(f.userB, (tx) =>
      ensureBaseCategories(f.workspaceB, "wishlist", tx),
    );

    expect(await rowsOf(f.workspaceA, "wishlist")).toEqual(before);
    expect(await rowsOf(f.workspaceB, "bucket")).toEqual([]);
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

  it("sur une liste vide, pose d'abord le jeu de base : aucune position en doublon", async () => {
    await emptyB("bucket");

    const created = await db.asUser(f.userB, (tx) =>
      saveCategory(f.workspaceB, { kind: "bucket", name: "Zen" }, tx),
    );

    const rows = await rowsOf(f.workspaceB, "bucket");
    expect(rows).toHaveLength(BASE_CATEGORY_KEYS.bucket.length + 1);
    expect(new Set(rows.map((r) => r.position)).size).toBe(rows.length);
    expect(created.position).toBe(BASE_CATEGORY_KEYS.bucket.length);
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
        saveCategory(f.workspaceA, { kind: "wishlist", name: "a\u200Bb" }, tx),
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
    // Les tests précédents ont reclassé des souhaits dans « Autre » de A : sans les retirer d'abord,
    // la clé étrangère wishlist_items_category_fk refuse la suppression (23503).
    await owner.query(
      `delete from wishlist_items where workspace_id = $1 and category_id in (
         select id from list_categories
         where workspace_id = $1 and kind = 'wishlist' and key = 'other')`,
      [f.workspaceA],
    );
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

  it("un souhait ajouté pendant la suppression : category_in_use, catégorie et souhait toujours là", async () => {
    const created = await db.asUser(f.userA, (tx) =>
      saveCategory(f.workspaceA, { kind: "wishlist", name: "Course" }, tx),
    );
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let held = () => {};
    const holding = new Promise<void>((resolve) => (held = resolve));
    // Seconde connexion : insère un souhait dans la catégorie sans valider (verrou de clé sur la catégorie).
    const holder = codeOf(
      db.asUser(f.userA2, async (tx) => {
        await tx.execute(sql`
          insert into wishlist_items (workspace_id, title, category_id)
          values (${f.workspaceA}::uuid, 'Concurrent', ${created.id}::uuid)`);
        held();
        await gate;
      }),
    );
    let setPid: (pid: number) => void = () => {};
    const pid = new Promise<number>((resolve) => (setPid = resolve));
    let blocked = false;
    let waiter: Promise<string> | null = null;
    try {
      await Promise.race([holding, holder]);
      waiter = codeOf(
        db.asUser(f.userA, async (tx) => {
          const { rows } = await tx.execute<{ pid: number }>(
            sql`select pg_backend_pid() as pid`,
          );
          setPid(rows[0]!.pid);
          await removeCategory(f.workspaceA, "wishlist", created.id, tx);
        }),
      );
      void waiter.then(() => setPid(-1));
      blocked = await waitForLockWait(owner, await pid, "transactionid");
    } finally {
      release();
    }
    const codes = [await holder, await waiter!];

    expect(blocked).toBe(true);
    expect(codes).toEqual(["ok", "category_in_use"]);
    expect((await rowsOf(f.workspaceA, "wishlist")).map((r) => r.id)).toContain(
      created.id,
    );
    const { rows } = await owner.query(
      `select category_id from wishlist_items where title = 'Concurrent' and workspace_id = $1`,
      [f.workspaceA],
    );
    expect(rows[0]?.category_id).toBe(created.id);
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
