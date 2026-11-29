// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const TX = { tx: true };
const withUserDb = vi.hoisted(() => vi.fn());
const listWishlistItems = vi.hoisted(() => vi.fn());
const listCategoriesOf = vi.hoisted(() => vi.fn());
const countUnpurchased = vi.hoisted(() => vi.fn());

vi.mock("@/db/client", () => ({ withUserDb }));
vi.mock("./queries", () => ({ listWishlistItems, countUnpurchased }));
vi.mock("@/modules/categories/queries", () => ({ listCategoriesOf }));

import { loadWishlist, loadWishlistCount } from "./load";

const W = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";

beforeEach(() => {
  vi.clearAllMocks();
  withUserDb.mockImplementation(
    async (_t: string, fn: (tx: unknown) => unknown) => fn(TX),
  );
});

describe("loadWishlist : lecture de l'écran", () => {
  it("lit souhaits et catégories wishlist dans une transaction du jeton, workspace explicite", async () => {
    listWishlistItems.mockResolvedValue({ open: ["a"], purchased: ["b"] });
    listCategoriesOf.mockResolvedValue(["c"]);

    const screen = await loadWishlist("jwt", W);

    expect(withUserDb).toHaveBeenCalledTimes(1);
    expect(withUserDb.mock.calls[0]![0]).toBe("jwt");
    expect(listWishlistItems).toHaveBeenCalledWith(W, TX);
    expect(listCategoriesOf).toHaveBeenCalledWith(W, "wishlist", TX);
    expect(screen).toEqual({ open: ["a"], purchased: ["b"], categories: ["c"] });
  });
});

describe("loadWishlistCount : lecture de la tuile du tableau de bord", () => {
  it("lit le nombre de souhaits non achetés dans une transaction du jeton, workspace explicite", async () => {
    countUnpurchased.mockResolvedValue(4);

    const count = await loadWishlistCount("jwt", W);

    expect(withUserDb.mock.calls[0]![0]).toBe("jwt");
    expect(countUnpurchased).toHaveBeenCalledWith(W, TX);
    expect(count).toBe(4);
  });
});
