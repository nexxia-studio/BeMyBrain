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

import { addItem, removeItem, setItemDone, updateItem } from "./mutations";
import { getBucketItem, listBucketItems } from "./queries";

// Isolation du module bucket (constitution 5) : userA vise le workspace B. Rien n'est lu ni écrit.

async function itemB() {
  const { rows } = await owner.query(
    `select title, category_id, due_on, done_at from bucket_items where id = $1`,
    [l.bucketItemB],
  );
  return rows[0];
}

describe("lectures croisées", () => {
  it("userA ne lit aucun élément du workspace B", async () => {
    const { open, done } = await db.asUser(f.userA, (tx) =>
      listBucketItems(f.workspaceB, tx),
    );

    expect([...open, ...done]).toEqual([]);
  });

  it("userA ne lit pas un élément de B par son id, avec le workspace de A ou celui de B", async () => {
    const viaA = await db.asUser(f.userA, (tx) =>
      getBucketItem(f.workspaceA, l.bucketItemB, tx),
    );
    const viaB = await db.asUser(f.userA, (tx) =>
      getBucketItem(f.workspaceB, l.bucketItemB, tx),
    );

    expect(viaA).toBeNull();
    expect(viaB).toBeNull();
  });
});

describe("écritures croisées", () => {
  it("userA n'ajoute rien chez B", async () => {
    const before = await owner.query(
      `select count(*)::int as n from bucket_items where workspace_id = $1`,
      [f.workspaceB],
    );

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        addItem(f.workspaceB, { title: "Intrus" }, tx),
      ),
    );

    const after = await owner.query(
      `select count(*)::int as n from bucket_items where workspace_id = $1`,
      [f.workspaceB],
    );
    expect(code).not.toBe("ok");
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it("userA ne modifie, ne coche ni ne supprime un élément de B", async () => {
    const before = await itemB();

    const codes = [];
    for (const ws of [f.workspaceA, f.workspaceB]) {
      codes.push(
        await codeOf(
          db.asUser(f.userA, (tx) =>
            updateItem(ws, l.bucketItemB, { title: "Piraté" }, tx),
          ),
        ),
        await codeOf(
          db.asUser(f.userA, (tx) => setItemDone(ws, l.bucketItemB, true, tx)),
        ),
        await codeOf(
          db.asUser(f.userA, (tx) => removeItem(ws, l.bucketItemB, tx)),
        ),
      );
    }

    expect(codes).not.toContain("ok");
    expect(await itemB()).toEqual(before);
  });

  it("userA ne range pas son élément dans une catégorie de B", async () => {
    const mine = await db.asUser(f.userA, (tx) =>
      addItem(f.workspaceA, { title: "Le mien" }, tx),
    );

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        updateItem(
          f.workspaceA,
          mine.id,
          { categoryId: l.bucketCategoryB },
          tx,
        ),
      ),
    );

    expect(code).toBe("category_not_found");
  });
});
