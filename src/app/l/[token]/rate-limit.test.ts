import { beforeEach, describe, expect, it } from "vitest";

import {
  allowCheck,
  CHECK_LIMIT,
  CHECK_WINDOW_MS,
  resetCheckLimit,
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

  it("purge les fenêtres échues quand la table est pleine", () => {
    for (let i = 0; i < 1000; i += 1) allowCheck(`k${i}`, 0);

    expect(allowCheck("neuf", CHECK_WINDOW_MS)).toBe(true);
  });
});
