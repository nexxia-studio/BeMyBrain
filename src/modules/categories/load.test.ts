// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const TX = { tx: true };
const withUserDb = vi.hoisted(() => vi.fn());
const ensureBaseCategories = vi.hoisted(() => vi.fn());

vi.mock("@/db/client", () => ({ withUserDb }));
vi.mock("./mutations", () => ({ ensureBaseCategories }));

import { bootstrapListCategories } from "./load";

const W = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";

beforeEach(() => {
  vi.clearAllMocks();
  withUserDb.mockImplementation(
    async (_t: string, fn: (tx: unknown) => unknown) => fn(TX),
  );
  ensureBaseCategories.mockResolvedValue(undefined);
});

describe("bootstrapListCategories : pose du jeu de base par la page", () => {
  it.each(["wishlist", "bucket"] as const)(
    "pose le jeu de base de %s dans sa propre transaction du jeton, workspace explicite",
    async (kind) => {
      await bootstrapListCategories("jwt", W, kind);

      expect(withUserDb).toHaveBeenCalledTimes(1);
      expect(withUserDb.mock.calls[0]![0]).toBe("jwt");
      expect(ensureBaseCategories).toHaveBeenCalledWith(W, kind, TX);
    },
  );
});
