// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as service from "./service";

const TX = { tx: true };
const withUserDb = vi.hoisted(() => vi.fn());
const setItemImage = vi.hoisted(() => vi.fn());

vi.mock("@/db/client", () => ({ withUserDb }));
vi.mock("./image", () => ({ setItemImage }));

const W = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const I = "3c6d1f0e-8a2b-4c5d-9e7f-0a1b2c3d4e5f";

beforeEach(() => {
  vi.clearAllMocks();
  withUserDb.mockImplementation(
    async (_t: string, fn: (tx: unknown) => unknown) => fn(TX),
  );
  setItemImage.mockResolvedValue({ applied: true });
});

describe("service wishlist : attachImage", () => {
  it("pose l'image dans une transaction du jeton, workspace transmis tel quel", async () => {
    const out = await service.attachImage(
      "jwt",
      W,
      I,
      "https://c.example/a.png",
      "https://b.example/",
    );

    expect(withUserDb).toHaveBeenCalledTimes(1);
    expect(withUserDb.mock.calls[0]![0]).toBe("jwt");
    expect(setItemImage).toHaveBeenCalledWith(
      W,
      I,
      "https://c.example/a.png",
      "https://b.example/",
      TX,
    );
    expect(out).toEqual({ applied: true });
  });

  it("n'exporte plus que attachImage : les écritures passent par le registre", () => {
    expect(Object.keys(service)).toEqual(["attachImage"]);
  });
});
