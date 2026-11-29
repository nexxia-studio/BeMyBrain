// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

// Verrous d'architecture (tâche 43) : qui peut importer quoi dans la chaîne « aperçu de lien ». Texte des
// sources hors tests, commentaires retirés ; import statique, dynamique ou vi.mock-less `require` compris.
const ROOT = join(__dirname, "../../..");
const SCREEN = "src/app/(app)/lists/wishlist/actions.ts";

const files = (readdirSync(join(ROOT, "src"), { recursive: true }) as string[])
  .filter((n) => /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n))
  .map((n) => join("src", n))
  .map((path) => ({
    path,
    text: readFileSync(join(ROOT, path), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, ""),
  }));

/** Fichiers dont une chaîne de module (import, import(), require) se termine par `target` (relatif ou `@/`). */
function importersOf(target: string, own: string): string[] {
  const pattern = new RegExp(
    `(?:from|import|require)\\s*\\(?\\s*["'](?:[^"']*/)?${target}["']`,
  );
  return files
    .filter((f) => f.path !== own && pattern.test(f.text))
    .map((f) => relative(".", f.path))
    .sort();
}

describe("importeurs de la chaîne d'aperçu de lien (module wishlist)", () => {
  it("seuls service.ts (attachImage) importent wishlist/image", () => {
    expect(importersOf("image", "src/modules/wishlist/image.ts")).toEqual([
      "src/modules/wishlist/service.ts",
    ]);
  });

  it("seuls image.ts, link-preview.ts et l'action d'aperçu importent image-url", () => {
    expect(
      importersOf("image-url", "src/modules/wishlist/image-url.ts"),
    ).toEqual(
      [
        "src/modules/wishlist/image.ts",
        "src/modules/wishlist/link-preview.ts",
        SCREEN,
      ].sort(),
    );
  });

  it("seule l'action d'aperçu de l'écran importe link-preview", () => {
    expect(
      importersOf("link-preview", "src/modules/wishlist/link-preview.ts"),
    ).toEqual([SCREEN]);
  });

  it("seule l'action de l'écran importe wishlist/service (attachImage), donc jamais le registre ni un actions.ts de module", () => {
    expect(
      importersOf("wishlist/service", "src/modules/wishlist/service.ts"),
    ).toEqual([SCREEN]);
  });

  it("aucun fichier de src/modules/actions ni src/modules/*/actions.ts ne cite attachImage, setItemImage, fetchLinkPreview ou imageUrl", () => {
    const guarded = files.filter(
      (f) =>
        f.path.startsWith("src/modules/actions/") ||
        /^src\/modules\/[^/]+\/actions\.ts$/.test(f.path),
    );

    expect(guarded.length).toBeGreaterThan(5);
    for (const f of guarded) {
      expect(f.text, f.path).not.toMatch(
        /attachImage|setItemImage|fetchLinkPreview|imageUrl|image_url/,
      );
    }
  });
});
