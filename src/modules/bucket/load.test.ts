// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const TX = { tx: true };
const withUserDb = vi.hoisted(() => vi.fn());
const listBucketItems = vi.hoisted(() => vi.fn());
const listCategoriesOf = vi.hoisted(() => vi.fn());

vi.mock("@/db/client", () => ({ withUserDb }));
vi.mock("./queries", () => ({ listBucketItems }));
vi.mock("@/modules/categories/queries", () => ({ listCategoriesOf }));

import { loadBucket } from "./load";

const W = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";

beforeEach(() => {
  vi.clearAllMocks();
  withUserDb.mockImplementation(
    async (_t: string, fn: (tx: unknown) => unknown) => fn(TX),
  );
});

describe("loadBucket : lecture de l'écran", () => {
  it("lit éléments et catégories bucket dans une transaction du jeton, workspace explicite", async () => {
    listBucketItems.mockResolvedValue({ open: ["a"], done: ["b"] });
    listCategoriesOf.mockResolvedValue(["c"]);

    const screen = await loadBucket("jwt", W);

    expect(withUserDb).toHaveBeenCalledTimes(1);
    expect(withUserDb.mock.calls[0]![0]).toBe("jwt");
    expect(listBucketItems).toHaveBeenCalledWith(W, TX);
    expect(listCategoriesOf).toHaveBeenCalledWith(W, "bucket", TX);
    expect(screen).toEqual({ open: ["a"], done: ["b"], categories: ["c"] });
  });
});
