import { describe, expect, it } from "vitest";

import { splitAndSort, type BucketItem } from "./order";

let n = 0;
function item(over: Partial<BucketItem>): BucketItem {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    title: `t${n}`,
    categoryId: "c",
    dueOn: null,
    doneAt: null,
    createdAt: new Date(2026, 0, 1, 0, 0, n),
    ...over,
  };
}

describe("tri des non faits", () => {
  it("date croissante, sans date en dernier, quel que soit l'ordre d'arrivée", () => {
    const sans = item({ title: "sans" });
    const tard = item({ title: "tard", dueOn: "2031-05-01" });
    const passee = item({ title: "passée", dueOn: "2019-01-01" });
    const tot = item({ title: "tôt", dueOn: "2027-01-01" });

    const { open } = splitAndSort([sans, tard, passee, tot]);

    expect(open.map((i) => i.title)).toEqual(["passée", "tôt", "tard", "sans"]);
  });

  it("même date ou sans date : création puis id, ordre stable", () => {
    const a = item({ title: "a", dueOn: "2030-01-01" });
    const b = item({ title: "b", dueOn: "2030-01-01" });
    const c = item({ title: "c" });
    const d = item({ title: "d" });
    const sameTime = new Date(2026, 5, 1);
    const e1 = item({
      id: "00000000-0000-4000-8000-00000000000e",
      title: "e1",
      createdAt: sameTime,
    });
    const e2 = item({
      id: "00000000-0000-4000-8000-00000000000f",
      title: "e2",
      createdAt: sameTime,
    });

    expect(splitAndSort([d, b, c, a]).open.map((i) => i.title)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(splitAndSort([e2, e1]).open.map((i) => i.title)).toEqual([
      "e1",
      "e2",
    ]);
  });
});

describe("faits à part", () => {
  it("les faits ne sont pas dans les non faits, le plus récent d'abord", () => {
    const vieux = item({ title: "vieux", doneAt: new Date(2026, 1, 1) });
    const recent = item({ title: "récent", doneAt: new Date(2026, 3, 1) });
    const ouvert = item({ title: "ouvert", dueOn: "2020-01-01" });

    const { open, done } = splitAndSort([vieux, ouvert, recent]);

    expect(open.map((i) => i.title)).toEqual(["ouvert"]);
    expect(done.map((i) => i.title)).toEqual(["récent", "vieux"]);
  });

  it("ne modifie pas le tableau reçu", () => {
    const input = [
      item({ dueOn: "2031-01-01" }),
      item({ dueOn: "2030-01-01" }),
    ];
    const copy = [...input];
    splitAndSort(input);
    expect(input).toEqual(copy);
  });
});
