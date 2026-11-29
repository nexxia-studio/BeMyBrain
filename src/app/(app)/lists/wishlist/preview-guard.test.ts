// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import {
  allowPreview,
  PREVIEW_LIMIT,
  PREVIEW_MAX_TRACKED,
  PREVIEW_WINDOW_MS,
  resetPreviewLimit,
  safeImageUrl,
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

describe("safeImageUrl", () => {
  it("garde une image https publique, refuse le reste", () => {
    expect(safeImageUrl("https://cdn.example/a.png")).toBe(
      "https://cdn.example/a.png",
    );
    for (const bad of [
      null,
      42,
      "http://cdn.example/a.png",
      "https://127.0.0.1/a.png",
      "https://[::1]/a.png",
      "https://0x7f.1/a.png",
      "https://localhost/a.png",
      "https://u:p@cdn.example/a.png",
    ])
      expect(safeImageUrl(bad), String(bad)).toBeNull();
  });
});
