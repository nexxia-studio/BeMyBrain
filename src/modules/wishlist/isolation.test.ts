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

import { setItemImage } from "./image";
import { addItem, removeItem, setItemPurchased, updateItem } from "./mutations";
import { getWishlistItem, listWishlistItems } from "./queries";

// Isolation du module wishlist (constitution 5) : userA vise le workspace B. Rien n'est lu ni écrit.

async function itemB() {
  const { rows } = await owner.query(
    `select title, url, image_url, brand, price_cents, priority, category_id, purchased_at from wishlist_items where id = $1`,
    [l.wishItemB],
  );
  return rows[0];
}

describe("lectures croisées", () => {
  it("userA ne lit aucun souhait du workspace B", async () => {
    const { open, purchased } = await db.asUser(f.userA, (tx) =>
      listWishlistItems(f.workspaceB, tx),
    );

    expect([...open, ...purchased]).toEqual([]);
  });

  it("userA ne lit pas un souhait de B par son id, avec le workspace de A ou celui de B", async () => {
    const viaA = await db.asUser(f.userA, (tx) =>
      getWishlistItem(f.workspaceA, l.wishItemB, tx),
    );
    const viaB = await db.asUser(f.userA, (tx) =>
      getWishlistItem(f.workspaceB, l.wishItemB, tx),
    );

    expect(viaA).toBeNull();
    expect(viaB).toBeNull();
  });
});

describe("écritures croisées", () => {
  it("userA n'ajoute rien chez B", async () => {
    const count = () =>
      owner.query(
        `select count(*)::int as n from wishlist_items where workspace_id = $1`,
        [f.workspaceB],
      );
    const before = await count();

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        addItem(f.workspaceB, { title: "Intrus" }, tx),
      ),
    );

    const after = await count();
    expect(code).not.toBe("ok");
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it("userA ne modifie, ne marque acheté, n'illustre ni ne supprime un souhait de B", async () => {
    const before = await itemB();

    const codes = [];
    for (const ws of [f.workspaceA, f.workspaceB]) {
      codes.push(
        await codeOf(
          db.asUser(f.userA, (tx) =>
            updateItem(ws, l.wishItemB, { title: "Piraté" }, tx),
          ),
        ),
        await codeOf(
          db.asUser(f.userA, (tx) =>
            setItemPurchased(ws, l.wishItemB, true, tx),
          ),
        ),
        await codeOf(
          db.asUser(f.userA, (tx) =>
            setItemImage(
              ws,
              l.wishItemB,
              "https://exemple.com/x.png",
              "https://exemple.com/x",
              tx,
            ),
          ),
        ),
        await codeOf(
          db.asUser(f.userA, (tx) => removeItem(ws, l.wishItemB, tx)),
        ),
      );
    }

    expect(codes).not.toContain("ok");
    expect(await itemB()).toEqual(before);
  });

  it("userA ne lit ni ne modifie la marque d'un souhait de B", async () => {
    await owner.query(`update wishlist_items set brand = $2 where id = $1`, [
      l.wishItemB,
      "Marque de B",
    ]);
    const before = await itemB();

    const codes = [];
    for (const ws of [f.workspaceA, f.workspaceB]) {
      codes.push(
        await codeOf(
          db.asUser(f.userA, (tx) =>
            updateItem(ws, l.wishItemB, { brand: "Piraté" }, tx),
          ),
        ),
        await codeOf(
          db.asUser(f.userA, (tx) =>
            updateItem(ws, l.wishItemB, { brand: null }, tx),
          ),
        ),
      );
    }
    const read = await db.asUser(f.userA, (tx) =>
      getWishlistItem(f.workspaceB, l.wishItemB, tx),
    );

    expect(codes).not.toContain("ok");
    expect(read).toBeNull();
    expect(await itemB()).toEqual(before);
  });

  it("userA ne range pas son souhait dans une catégorie de B", async () => {
    const mine = await db.asUser(f.userA, (tx) =>
      addItem(f.workspaceA, { title: "Le mien" }, tx),
    );

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        updateItem(f.workspaceA, mine.id, { categoryId: l.wishCategoryB }, tx),
      ),
    );

    expect(code).toBe("category_not_found");
  });
});
