// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const TX = { tx: true };
const withUserDb = vi.hoisted(() => vi.fn());
const addItem = vi.hoisted(() => vi.fn());
const updateItem = vi.hoisted(() => vi.fn());
const setItemPurchased = vi.hoisted(() => vi.fn());
const removeItem = vi.hoisted(() => vi.fn());
const getWishlistItem = vi.hoisted(() => vi.fn());
const setItemImage = vi.hoisted(() => vi.fn());

vi.mock("@/db/client", () => ({ withUserDb }));
vi.mock("./mutations", () => ({
  addItem,
  updateItem,
  setItemPurchased,
  removeItem,
}));
vi.mock("./queries", () => ({ getWishlistItem }));
vi.mock("./image", () => ({ setItemImage }));

import {
  attachImage,
  createItem,
  deleteItem,
  editItem,
  markItemPurchased,
} from "./service";

const W = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const I = "3c6d1f0e-8a2b-4c5d-9e7f-0a1b2c3d4e5f";

beforeEach(() => {
  vi.clearAllMocks();
  withUserDb.mockImplementation(
    async (_t: string, fn: (tx: unknown) => unknown) => fn(TX),
  );
});

describe("service wishlist : une transaction du jeton, workspace transmis tel quel", () => {
  it("createItem, attachImage, markItemPurchased, deleteItem", async () => {
    await createItem("jwt", W, { title: "V" });
    await attachImage(
      "jwt",
      W,
      I,
      "https://c.example/a.png",
      "https://b.example/",
    );
    await markItemPurchased("jwt", W, I, true);
    await deleteItem("jwt", W, I);

    expect(addItem).toHaveBeenCalledWith(W, { title: "V" }, TX);
    expect(setItemImage).toHaveBeenCalledWith(
      W,
      I,
      "https://c.example/a.png",
      "https://b.example/",
      TX,
    );
    expect(setItemPurchased).toHaveBeenCalledWith(W, I, true, TX);
    expect(removeItem).toHaveBeenCalledWith(W, I, TX);
    expect(withUserDb.mock.calls.every((c) => c[0] === "jwt")).toBe(true);
  });

  it("editItem lit l'état d'avant puis modifie dans la même transaction", async () => {
    getWishlistItem.mockResolvedValue({ url: "a" });
    updateItem.mockResolvedValue({ url: "b" });

    const out = await editItem("jwt", W, I, { title: "X" });

    expect(withUserDb).toHaveBeenCalledTimes(1);
    expect(getWishlistItem.mock.invocationCallOrder[0]).toBeLessThan(
      updateItem.mock.invocationCallOrder[0]!,
    );
    expect(out).toEqual({ before: { url: "a" }, item: { url: "b" } });
  });
});
