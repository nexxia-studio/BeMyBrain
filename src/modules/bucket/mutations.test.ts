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
import { getBucketItem } from "./queries";

// Écritures du module bucket contre la branche test (migration 0016 requise : rouge en local avant fusion,
// preuve par la CI éphémère).

const add = (input: Parameters<typeof addItem>[1]) =>
  db.asUser(f.userA, (tx) => addItem(f.workspaceA, input, tx));

describe("addItem", () => {
  it("sans catégorie, range dans « Autre » de la bucket list", async () => {
    const item = await add({ title: "Voir les aurores boréales" });

    const { rows } = await owner.query<{ key: string; kind: string }>(
      `select key, kind from list_categories where id = $1`,
      [item.categoryId],
    );
    expect(rows[0]).toEqual({ key: "other", kind: "bucket" });
    expect(item.doneAt).toBeNull();
  });

  it("accepte une date passée, stockée telle quelle", async () => {
    const item = await add({ title: "Déjà prévu", dueOn: "2019-03-04" });

    expect(item.dueOn).toBe("2019-03-04");
  });

  it("120 caractères maximum", async () => {
    const ok = await codeOf(add({ title: "a".repeat(120) }));
    const tooLong = await codeOf(add({ title: "a".repeat(121) }));

    expect(ok).toBe("ok");
    expect(tooLong).toBe("title_too_long");
  });

  it("catégorie d'un autre workspace refusée", async () => {
    const code = await codeOf(
      add({ title: "Intrus", categoryId: l.bucketCategoryB }),
    );

    expect(code).toBe("category_not_found");
  });

  it("catégorie de la wishlist refusée", async () => {
    const code = await codeOf(
      add({ title: "Mauvaise liste", categoryId: l.wishCategoryA }),
    );

    expect(code).toBe("category_not_found");
  });

  it("n'écrit jamais kind ni workspace d'un paramètre", async () => {
    const code = await codeOf(
      add({ title: "X", kind: "wishlist" } as unknown as { title: string }),
    );

    expect(code).toBe("invalid_params");
  });
});

describe("setItemDone", () => {
  it("cocher range dans les faits, décocher le remet", async () => {
    const item = await add({ title: "À cocher" });

    const checked = await db.asUser(f.userA, (tx) =>
      setItemDone(f.workspaceA, item.id, true, tx),
    );
    const unchecked = await db.asUser(f.userA, (tx) =>
      setItemDone(f.workspaceA, item.id, false, tx),
    );

    expect(checked.doneAt).toBeInstanceOf(Date);
    expect(unchecked.doneAt).toBeNull();
  });

  it("cocher deux fois garde la première date", async () => {
    const item = await add({ title: "Deux fois" });

    const first = await db.asUser(f.userA, (tx) =>
      setItemDone(f.workspaceA, item.id, true, tx),
    );
    const second = await db.asUser(f.userA, (tx) =>
      setItemDone(f.workspaceA, item.id, true, tx),
    );

    expect(second.doneAt).toEqual(first.doneAt);
  });
});

describe("updateItem", () => {
  it("modifie le titre et efface la date", async () => {
    const item = await add({ title: "Avant", dueOn: "2030-01-01" });

    const updated = await db.asUser(f.userA, (tx) =>
      updateItem(f.workspaceA, item.id, { title: "Après", dueOn: null }, tx),
    );

    expect(updated.title).toBe("Après");
    expect(updated.dueOn).toBeNull();
  });

  it("refuse la catégorie d'un autre workspace", async () => {
    const item = await add({ title: "Reste" });

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        updateItem(
          f.workspaceA,
          item.id,
          { categoryId: l.bucketCategoryB },
          tx,
        ),
      ),
    );

    expect(code).toBe("category_not_found");
  });

  it("élément inconnu : item_not_found", async () => {
    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        updateItem(
          f.workspaceA,
          "00000000-0000-4000-8000-000000000000",
          { title: "X" },
          tx,
        ),
      ),
    );

    expect(code).toBe("item_not_found");
  });
});

describe("removeItem", () => {
  it("supprime l'élément", async () => {
    const item = await add({ title: "À supprimer" });

    await db.asUser(f.userA, (tx) => removeItem(f.workspaceA, item.id, tx));

    const after = await db.asUser(f.userA, (tx) =>
      getBucketItem(f.workspaceA, item.id, tx),
    );
    expect(after).toBeNull();
  });
});
