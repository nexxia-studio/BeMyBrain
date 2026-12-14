// @vitest-environment node
import { describe, expect, it } from "vitest";

import { splitAndSort, type WishlistItem } from "./order";

let n = 0;
function item(over: Partial<WishlistItem>): WishlistItem {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    title: `t${n}`,
    url: null,
    imageUrl: null,
    brand: null,
    priceCents: null,
    priority: "medium",
    categoryId: "c",
    purchasedAt: null,
    createdAt: new Date("2030-01-01T00:00:00Z"),
    ...over,
  };
}
const day = (d: number) => new Date(Date.UTC(2030, 0, d));

describe("splitAndSort (wishlist)", () => {
  it("non achetés : high avant medium avant someday", () => {
    const a = item({ priority: "someday" });
    const b = item({ priority: "high" });
    const c = item({ priority: "medium" });

    const { open } = splitAndSort([a, b, c]);

    expect(open.map((i) => i.id)).toEqual([b.id, c.id, a.id]);
  });

  it("à priorité égale, le plus récemment créé d'abord", () => {
    const old = item({ createdAt: day(1) });
    const recent = item({ createdAt: day(5) });

    expect(splitAndSort([old, recent]).open.map((i) => i.id)).toEqual([
      recent.id,
      old.id,
    ]);
  });

  it("égalité complète : uuid en minuscules, ordre stable", () => {
    const b = item({ id: "B0000000-0000-4000-8000-000000000000" });
    const a = item({ id: "a0000000-0000-4000-8000-000000000000" });

    expect(splitAndSort([b, a]).open.map((i) => i.id)).toEqual([a.id, b.id]);
    expect(splitAndSort([a, b]).open.map((i) => i.id)).toEqual([a.id, b.id]);
  });

  it("acheté part dans la section achetée, le plus récemment acheté d'abord", () => {
    const open = item({});
    const early = item({ purchasedAt: day(2) });
    const late = item({ purchasedAt: day(9) });

    const out = splitAndSort([early, open, late]);

    expect(out.open.map((i) => i.id)).toEqual([open.id]);
    expect(out.purchased.map((i) => i.id)).toEqual([late.id, early.id]);
  });

  it("ne modifie pas le tableau reçu", () => {
    const list = [item({ priority: "someday" }), item({ priority: "high" })];
    const copy = [...list];

    splitAndSort(list);

    expect(list).toEqual(copy);
  });
});
