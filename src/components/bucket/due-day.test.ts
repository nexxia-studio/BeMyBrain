import { afterEach, describe, expect, it } from "vitest";

import { formatDueDay, isPastDay } from "./due-day";

const initialTz = process.env.TZ;
afterEach(() => {
  if (initialTz === undefined) delete process.env.TZ;
  else process.env.TZ = initialTz;
});

describe("formatDueDay", () => {
  it("une date AAAA-MM-JJ s'affiche le bon jour quel que soit le fuseau (fuseau négatif compris)", () => {
    process.env.TZ = "America/Los_Angeles";
    // Témoin : par minuit UTC, ce fuseau afficherait la veille (le piège évité).
    expect(new Date("2028-03-12").getDate()).toBe(11);

    expect(formatDueDay("2028-03-12", "fr")).toMatch(/^12 mars 2028$/);
    expect(formatDueDay("2028-03-12", "en")).toBe("Mar 12, 2028");
    process.env.TZ = "Pacific/Kiritimati";
    expect(formatDueDay("2028-03-12", "fr")).toMatch(/^12 mars 2028$/);
  });

  it("rend une chaîne inattendue telle quelle", () => {
    expect(formatDueDay("demain", "fr")).toBe("demain");
  });
});

describe("isPastDay", () => {
  const NOW = new Date("2026-11-29T12:00:00Z");

  it("hier est passé, aujourd'hui et demain ne le sont pas", () => {
    expect(isPastDay("2026-11-28", NOW, "Asia/Tokyo")).toBe(true);
    expect(isPastDay("2026-11-29", NOW, "Asia/Tokyo")).toBe(false);
    expect(isPastDay("2026-11-30", NOW, "Asia/Tokyo")).toBe(false);
  });

  it("suit le jour calendaire du fuseau donné, pas celui d'UTC", () => {
    const lateEvening = new Date("2026-11-29T23:30:00Z"); // déjà le 30 à Tokyo
    expect(isPastDay("2026-11-29", lateEvening, "Asia/Tokyo")).toBe(true);
    expect(isPastDay("2026-11-29", lateEvening, "America/Los_Angeles")).toBe(
      false,
    );
  });
});
