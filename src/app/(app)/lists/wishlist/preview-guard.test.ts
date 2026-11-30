// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import {
  allowPreview,
  PREVIEW_LIMIT,
  PREVIEW_MAX_TRACKED,
  PREVIEW_WINDOW_MS,
  resetPreviewLimit,
  trackedPreviewCount,
} from "./preview-guard";

beforeEach(resetPreviewLimit);

describe("allowPreview", () => {
  it("admet PREVIEW_LIMIT demandes par fenêtre puis refuse, par utilisateur", () => {
    for (let i = 0; i < PREVIEW_LIMIT; i++)
      expect(allowPreview("a", 0)).toBe(true);
    expect(allowPreview("a", 1)).toBe(false);
    expect(allowPreview("b", 1)).toBe(true);
  });

  it("la fenêtre échue repart de zéro", () => {
    for (let i = 0; i <= PREVIEW_LIMIT; i++) allowPreview("a", 0);
    expect(allowPreview("a", PREVIEW_WINDOW_MS)).toBe(true);
  });

  it("la table reste bornée sous un flot d'utilisateurs", () => {
    for (let i = 0; i < PREVIEW_MAX_TRACKED * 3; i++) allowPreview(`u${i}`, i);
    expect(trackedPreviewCount()).toBeLessThanOrEqual(PREVIEW_MAX_TRACKED);
  });
});
