import { describe, expect, it } from "vitest";

import { isFixtureName, isOlderThan } from "./sweep-fixtures";

describe("balayage des fixtures : motif de nom", () => {
  it("accepte les noms de fixture exacts", () => {
    expect(isFixtureName("test-A-1a2b3c4d")).toBe(true);
    expect(isFixtureName("test-B-00000000")).toBe(true);
  });

  it.each([
    "test-C-1a2b3c4d",
    "test-A-1a2b3c4",
    "test-A-1a2b3c4de",
    "test-A-1A2B3C4D",
    "xtest-A-1a2b3c4d",
    "test-A-1a2b3c4d-suite",
    "test-A-1a2b3c4d\n",
    "pirate",
    "",
  ])("refuse %j", (name) => {
    expect(isFixtureName(name)).toBe(false);
  });
});

describe("balayage des fixtures : ancienneté", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  const hour = 60 * 60 * 1000;

  it("garde un workspace plus récent que le seuil", () => {
    expect(isOlderThan(new Date(now.getTime() - 5 * 60_000), hour, now)).toBe(
      false,
    );
  });

  it("garde un workspace exactement au seuil", () => {
    expect(isOlderThan(new Date(now.getTime() - hour), hour, now)).toBe(false);
  });

  it("balaie un workspace plus vieux que le seuil", () => {
    expect(isOlderThan(new Date(now.getTime() - hour - 1), hour, now)).toBe(
      true,
    );
  });

  it("garde une date future ou invalide", () => {
    expect(isOlderThan(new Date(now.getTime() + hour), hour, now)).toBe(false);
    expect(isOlderThan(new Date("pas une date"), hour, now)).toBe(false);
  });
});
