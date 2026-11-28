import { beforeEach, describe, expect, it } from "vitest";

import {
  allowCheck,
  CHECK_LIMIT,
  CHECK_WINDOW_MS,
  MAX_TRACKED,
  resetCheckLimit,
  trackedCount,
} from "./rate-limit";

beforeEach(resetCheckLimit);

describe("limite des cochages invités", () => {
  it("admet CHECK_LIMIT cochages par fenêtre et par lien, refuse le suivant", () => {
    for (let i = 0; i < CHECK_LIMIT; i += 1)
      expect(allowCheck("a", 1000)).toBe(true);
    expect(allowCheck("a", 1000)).toBe(false);
    expect(allowCheck("b", 1000)).toBe(true);
  });

  it("repart à zéro à la fin de la fenêtre", () => {
    for (let i = 0; i <= CHECK_LIMIT; i += 1) allowCheck("a", 0);

    expect(allowCheck("a", CHECK_WINDOW_MS - 1)).toBe(false);
    expect(allowCheck("a", CHECK_WINDOW_MS)).toBe(true);
  });

  it("un flot de 10 000 clés distinctes ne dépasse jamais la borne", () => {
    for (let i = 0; i < 10_000; i += 1) {
      allowCheck(`k${i}`, i);
      expect(trackedCount()).toBeLessThanOrEqual(MAX_TRACKED);
    }
  });

  it("évince la plus ancienne clé quand la table est pleine, garde la récente", () => {
    for (let i = 0; i < MAX_TRACKED; i += 1) allowCheck(`k${i}`, i);
    for (let i = 0; i <= CHECK_LIMIT; i += 1) allowCheck("recent", 500);

    // k0 évincée : repart à zéro (admise), et la plus récente garde son compte (refusée).
    expect(trackedCount()).toBeLessThanOrEqual(MAX_TRACKED);
    expect(allowCheck("recent", 501)).toBe(false);
    for (let i = 0; i < CHECK_LIMIT; i += 1) allowCheck("k0", 502);
    expect(allowCheck("k0", 502)).toBe(false);
  });

  it("purge les fenêtres échues avant d'évincer", () => {
    for (let i = 0; i < MAX_TRACKED; i += 1) allowCheck(`k${i}`, 0);

    expect(allowCheck("neuf", CHECK_WINDOW_MS)).toBe(true);
    expect(trackedCount()).toBe(1);
  });
});
