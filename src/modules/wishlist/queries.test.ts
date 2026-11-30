// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestUserDb } from "../../../tests/factories/as-user";
import {
  createOwnerPool,
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../../../tests/factories/core";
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

import { addItem, setItemPurchased } from "./mutations";
import {
  getWishlistItem,
  getWishlistItemForUpdate,
  listWishlistItems,
} from "./queries";

// Lectures du module wishlist contre la branche test (migration 0016 requise : rouge en local avant fusion,
// preuve par la CI éphémère).

const seed = (input: Parameters<typeof addItem>[1]) =>
  db.asUser(f.userA, (tx) => addItem(f.workspaceA, input, tx));

describe("listWishlistItems", () => {
  it("tri : high avant medium avant someday ; acheté dans la section achetée", async () => {
    const someday = await seed({ title: "tri-someday", priority: "someday" });
    const high = await seed({ title: "tri-high", priority: "high" });
    const medium = await seed({ title: "tri-medium" });
    const bought = await seed({ title: "tri-acheté", priority: "high" });
    await db.asUser(f.userA, (tx) =>
      setItemPurchased(f.workspaceA, bought.id, true, tx),
    );

    const { open, purchased } = await db.asUser(f.userA, (tx) =>
      listWishlistItems(f.workspaceA, tx),
    );

    const ids = open.map((i) => i.id);
    expect(ids.indexOf(high.id)).toBeLessThan(ids.indexOf(medium.id));
    expect(ids.indexOf(medium.id)).toBeLessThan(ids.indexOf(someday.id));
    expect(ids).not.toContain(bought.id);
    expect(purchased.map((i) => i.id)).toContain(bought.id);
  });

  it("rend le prix en centimes entiers, tel quel", async () => {
    const item = await seed({ title: "prix-lu", price: "19,90" });

    const read = await db.asUser(f.userA, (tx) =>
      getWishlistItem(f.workspaceA, item.id, tx),
    );

    expect(read?.priceCents).toBe(1990);
  });

  it("ne lit que le workspace demandé", async () => {
    const { open, purchased } = await db.asUser(f.userA, (tx) =>
      listWishlistItems(f.workspaceA, tx),
    );

    expect([...open, ...purchased].map((i) => i.id)).not.toContain(l.wishItemB);
  });

  it("getWishlistItem renvoie null pour un id inconnu", async () => {
    const item = await db.asUser(f.userA, (tx) =>
      getWishlistItem(f.workspaceA, "00000000-0000-4000-8000-000000000000", tx),
    );

    expect(item).toBeNull();
  });
});

describe("getWishlistItemForUpdate", () => {
  it("rend le souhait de son workspace (ligne verrouillée), null pour un id inconnu ou d'un autre workspace", async () => {
    const item = await seed({ title: "verrou" });

    const [own, unknown, other] = await db.asUser(f.userA, (tx) =>
      Promise.all([
        getWishlistItemForUpdate(f.workspaceA, item.id, tx),
        getWishlistItemForUpdate(
          f.workspaceA,
          "00000000-0000-4000-8000-000000000000",
          tx,
        ),
        getWishlistItemForUpdate(f.workspaceA, l.wishItemB, tx),
      ]),
    );

    expect(own?.id).toBe(item.id);
    expect(unknown).toBeNull();
    expect(other).toBeNull();
  });
});
