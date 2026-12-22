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

// Écritures du module wishlist contre la branche test (migration 0016 requise : rouge en local avant fusion,
// preuve par la CI éphémère).

const add = (input: Parameters<typeof addItem>[1]) =>
  db.asUser(f.userA, (tx) => addItem(f.workspaceA, input, tx));

describe("addItem", () => {
  it("sans catégorie ni priorité, range dans « Autre » de la wishlist en medium", async () => {
    const item = await add({ title: "Casque audio" });

    const { rows } = await owner.query<{ key: string; kind: string }>(
      `select key, kind from list_categories where id = $1`,
      [item.categoryId],
    );
    expect(rows[0]).toEqual({ key: "other", kind: "wishlist" });
    expect(item.priority).toBe("medium");
    expect(item.purchasedAt).toBeNull();
    expect(item.imageUrl).toBeNull();
  });

  it("« 19,90 » devient 1990 centimes, « 19.9 » aussi", async () => {
    const a = await add({ title: "Prix virgule", price: "19,90" });
    const b = await add({ title: "Prix point", price: "19.9" });

    expect(a.priceCents).toBe(1990);
    expect(b.priceCents).toBe(1990);
  });

  it("« 1e3 » est refusé", async () => {
    const code = await codeOf(add({ title: "Exposant", price: "1e3" }));

    expect(code).toBe("invalid_price");
  });

  it("un lien http:// est refusé à l'enregistrement", async () => {
    const code = await codeOf(
      add({ title: "Sans TLS", url: "http://exemple.com/a" }),
    );

    expect(code).toBe("invalid_url");
  });

  it("enregistre un lien https", async () => {
    const item = await add({
      title: "Avec lien",
      url: "https://exemple.com/a",
    });

    expect(item.url).toBe("https://exemple.com/a");
  });

  it("120 caractères maximum", async () => {
    const ok = await codeOf(add({ title: "a".repeat(120) }));
    const tooLong = await codeOf(add({ title: "a".repeat(121) }));

    expect(ok).toBe("ok");
    expect(tooLong).toBe("title_too_long");
  });

  it("catégorie d'un autre workspace refusée", async () => {
    const code = await codeOf(
      add({ title: "Intrus", categoryId: l.wishCategoryB }),
    );

    expect(code).toBe("category_not_found");
  });

  it("catégorie de la bucket list refusée", async () => {
    const code = await codeOf(
      add({ title: "Mauvaise liste", categoryId: l.bucketCategoryA }),
    );

    expect(code).toBe("category_not_found");
  });

  it("n'écrit jamais kind, workspace ni image d'un paramètre", async () => {
    for (const extra of [
      { kind: "bucket" },
      { workspaceId: f.workspaceB },
      { imageUrl: "https://exemple.com/a.png" },
    ]) {
      const code = await codeOf(add({ title: "X", ...extra }));

      expect(code).toBe("invalid_params");
    }
  });
});

describe("marque (migration 0017 requise)", () => {
  it("addItem écrit la marque nettoyée, sans marque rend null", async () => {
    const withBrand = await add({ title: "Chaussures", brand: "  Nike " });
    const without = await add({ title: "Sans marque", brand: "" });

    expect(withBrand.brand).toBe("Nike");
    expect(without.brand).toBeNull();
  });

  it("updateItem écrit, puis efface la marque (null ou vide)", async () => {
    const item = await add({ title: "À marquer" });
    const set = await db.asUser(f.userA, (tx) =>
      updateItem(f.workspaceA, item.id, { brand: "Sony" }, tx),
    );
    const cleared = await db.asUser(f.userA, (tx) =>
      updateItem(f.workspaceA, item.id, { brand: null }, tx),
    );
    const again = await db.asUser(f.userA, (tx) =>
      updateItem(f.workspaceA, item.id, { brand: "Bose" }, tx),
    );
    const emptied = await db.asUser(f.userA, (tx) =>
      updateItem(f.workspaceA, item.id, { brand: "" }, tx),
    );

    expect(set.brand).toBe("Sony");
    expect(cleared.brand).toBeNull();
    expect(again.brand).toBe("Bose");
    expect(emptied.brand).toBeNull();
  });

  it("61 caractères refusés avant toute requête", async () => {
    const code = await codeOf(add({ title: "Trop", brand: "a".repeat(61) }));

    expect(code).toBe("brand_too_long");
  });
});

describe("setItemPurchased", () => {
  it("acheté déplace dans la section achetée, non acheté le remet", async () => {
    const item = await add({ title: "À acheter" });

    const bought = await db.asUser(f.userA, (tx) =>
      setItemPurchased(f.workspaceA, item.id, true, tx),
    );
    const inList = await db.asUser(f.userA, (tx) =>
      listWishlistItems(f.workspaceA, tx),
    );
    const back = await db.asUser(f.userA, (tx) =>
      setItemPurchased(f.workspaceA, item.id, false, tx),
    );

    expect(bought.purchasedAt).toBeInstanceOf(Date);
    expect(inList.purchased.map((i) => i.id)).toContain(item.id);
    expect(inList.open.map((i) => i.id)).not.toContain(item.id);
    expect(back.purchasedAt).toBeNull();
  });

  it("marquer acheté deux fois garde la première date", async () => {
    const item = await add({ title: "Deux fois" });

    const first = await db.asUser(f.userA, (tx) =>
      setItemPurchased(f.workspaceA, item.id, true, tx),
    );
    const second = await db.asUser(f.userA, (tx) =>
      setItemPurchased(f.workspaceA, item.id, true, tx),
    );

    expect(second.purchasedAt).toEqual(first.purchasedAt);
  });
});

describe("updateItem", () => {
  it("modifie titre et priorité, efface le prix et le lien", async () => {
    const item = await add({
      title: "Avant",
      price: "5",
      url: "https://exemple.com/a",
    });

    const updated = await db.asUser(f.userA, (tx) =>
      updateItem(
        f.workspaceA,
        item.id,
        { title: "Après", priority: "high", price: null, url: null },
        tx,
      ),
    );

    expect(updated).toMatchObject({
      title: "Après",
      priority: "high",
      priceCents: null,
      url: null,
    });
  });

  it("refuse la catégorie d'un autre workspace", async () => {
    const item = await add({ title: "Reste" });

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        updateItem(f.workspaceA, item.id, { categoryId: l.wishCategoryB }, tx),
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

describe("image d'aperçu (fonction réservée)", () => {
  it("setItemImage pose l'image ; un autre lien l'efface, le même la garde", async () => {
    const item = await add({
      title: "Aperçu",
      url: "https://exemple.com/a",
    });
    await db.asUser(f.userA, (tx) =>
      setItemImage(
        f.workspaceA,
        item.id,
        "https://exemple.com/a.png",
        "https://exemple.com/a",
        tx,
      ),
    );

    const same = await db.asUser(f.userA, (tx) =>
      updateItem(f.workspaceA, item.id, { url: "https://exemple.com/a" }, tx),
    );
    const other = await db.asUser(f.userA, (tx) =>
      updateItem(f.workspaceA, item.id, { url: "https://exemple.com/b" }, tx),
    );

    expect(same.imageUrl).toBe("https://exemple.com/a.png");
    expect(other.imageUrl).toBeNull();
  });

  it("passer à url: null efface l'image", async () => {
    const item = await add({
      title: "Lien retiré",
      url: "https://exemple.com/a",
    });
    await db.asUser(f.userA, (tx) =>
      setItemImage(
        f.workspaceA,
        item.id,
        "https://exemple.com/a.png",
        "https://exemple.com/a",
        tx,
      ),
    );

    const updated = await db.asUser(f.userA, (tx) =>
      updateItem(f.workspaceA, item.id, { url: null }, tx),
    );

    expect(updated.url).toBeNull();
    expect(updated.imageUrl).toBeNull();
  });

  it("l'aperçu lent d'un ancien lien ne pose pas son image (course)", async () => {
    const item = await add({
      title: "Course",
      url: "https://exemple.com/a",
    });
    await db.asUser(f.userA, (tx) =>
      updateItem(f.workspaceA, item.id, { url: "https://exemple.com/b" }, tx),
    );

    const late = await db.asUser(f.userA, (tx) =>
      setItemImage(
        f.workspaceA,
        item.id,
        "https://exemple.com/a.png",
        "https://exemple.com/a",
        tx,
      ),
    );

    const read = await db.asUser(f.userA, (tx) =>
      getWishlistItem(f.workspaceA, item.id, tx),
    );
    expect(late).toEqual({ applied: false });
    expect(read?.imageUrl).toBeNull();
  });

  it("l'aperçu d'un lien effacé ne laisse pas d'image sans lien", async () => {
    const item = await add({
      title: "Sans lien",
      url: "https://exemple.com/a",
    });
    await db.asUser(f.userA, (tx) =>
      updateItem(f.workspaceA, item.id, { url: null }, tx),
    );

    const late = await db.asUser(f.userA, (tx) =>
      setItemImage(
        f.workspaceA,
        item.id,
        "https://exemple.com/a.png",
        "https://exemple.com/a",
        tx,
      ),
    );

    const read = await db.asUser(f.userA, (tx) =>
      getWishlistItem(f.workspaceA, item.id, tx),
    );
    expect(late).toEqual({ applied: false });
    expect(read?.imageUrl).toBeNull();
  });

  it("setItemImage refuse une image http://", async () => {
    const item = await add({ title: "Image http" });

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        setItemImage(
          f.workspaceA,
          item.id,
          "http://exemple.com/a.png",
          "https://exemple.com/a",
          tx,
        ),
      ),
    );

    expect(code).toBe("invalid_url");
  });
});

describe("removeItem", () => {
  it("supprime le souhait", async () => {
    const item = await add({ title: "À supprimer" });

    await db.asUser(f.userA, (tx) => removeItem(f.workspaceA, item.id, tx));

    const after = await db.asUser(f.userA, (tx) =>
      getWishlistItem(f.workspaceA, item.id, tx),
    );
    expect(after).toBeNull();
  });
});
