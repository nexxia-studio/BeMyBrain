// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";

import { describe, expect, it } from "vitest";

// Verrous d'architecture (tâche 43) : qui peut importer quoi dans la chaîne « aperçu de lien ». Texte des
// sources hors tests, commentaires retirés. Chaque chemin de module cité (import, réexport, import(), require)
// est RÉSOLU (relatif au fichier, ou `@/` = src/), extension facultative retirée, puis comparé au fichier visé :
// `next/image` n'est pas `wishlist/image`.
const ROOT = join(__dirname, "../../..");
const SCREEN = "src/app/(app)/lists/wishlist/actions.ts";

const SPECIFIER = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"']+)["']/g;
const EXTENSION = /\.[cm]?[jt]sx?$/;

/** Chemins de modules cités par un source. */
function specifiersOf(text: string): string[] {
  return [...text.matchAll(SPECIFIER)].map((m) => m[1]!);
}

/** Chemin résolu depuis la racine du dépôt, sans extension ; null pour un paquet (`next/image`). */
function resolveSpecifier(spec: string, fromPath: string): string | null {
  let resolved: string;
  if (spec.startsWith("@/")) resolved = `src/${spec.slice(2)}`;
  else if (spec.startsWith("."))
    resolved = normalize(join(dirname(fromPath), spec));
  else return null;
  return resolved.replace(EXTENSION, "");
}

/** `target` : chemin sans extension, depuis la racine (ex. `src/modules/wishlist/image`). */
function importsTarget(text: string, fromPath: string, target: string) {
  return specifiersOf(text).some(
    (spec) => resolveSpecifier(spec, fromPath) === target,
  );
}

const files = (readdirSync(join(ROOT, "src"), { recursive: true }) as string[])
  .filter((n) => /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n))
  .map((n) => join("src", n))
  .map((path) => ({
    path,
    text: readFileSync(join(ROOT, path), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, ""),
  }));

function importersOf(target: string): string[] {
  return files
    .filter((f) => importsTarget(f.text, f.path, target))
    .map((f) => relative(".", f.path))
    .sort();
}

describe("détecteur d'importeurs", () => {
  const from = "src/modules/wishlist/a.ts";
  const image = "src/modules/wishlist/image";

  it.each([
    'import { x } from "./image";',
    'import { x } from "./image.js";',
    'import { x } from "./image.ts";',
    'import { x } from "@/modules/wishlist/image";',
    'import { x } from "@/modules/wishlist/image.js";',
    'export { x } from "./image";',
    'export * from "./image.js";',
    'const m = await import("./image");',
    'const m = require("./image.cjs");',
    'import { x } from "../wishlist/image";',
  ])("détecte %s", (code) => {
    expect(importsTarget(code, from, image)).toBe(true);
  });

  it("détecte link-preview.js et service.js", () => {
    expect(
      importsTarget(
        'import { f } from "./link-preview.js";',
        from,
        "src/modules/wishlist/link-preview",
      ),
    ).toBe(true);
    expect(
      importsTarget(
        'import { f } from "./service.js";',
        from,
        "src/modules/wishlist/service",
      ),
    ).toBe(true);
  });

  it.each([
    'import Image from "next/image";',
    'import { x } from "./image-url";',
    'import { x } from "../shopping/image";',
    'import { x } from "@/modules/bucket/image";',
  ])("ignore %s", (code) => {
    expect(importsTarget(code, from, image)).toBe(false);
  });
});

describe("importeurs de la chaîne d'aperçu de lien (module wishlist)", () => {
  it("seuls service.ts (attachImage) importent wishlist/image", () => {
    expect(importersOf("src/modules/wishlist/image")).toEqual([
      "src/modules/wishlist/service.ts",
    ]);
  });

  it("seuls image.ts, link-preview.ts et l'action d'aperçu importent image-url", () => {
    expect(importersOf("src/modules/wishlist/image-url")).toEqual(
      [
        "src/modules/wishlist/image.ts",
        "src/modules/wishlist/link-preview.ts",
        SCREEN,
      ].sort(),
    );
  });

  it("seule l'action d'aperçu de l'écran importe link-preview", () => {
    expect(importersOf("src/modules/wishlist/link-preview")).toEqual([SCREEN]);
  });

  it("seule l'action de l'écran importe wishlist/service (attachImage), donc jamais le registre ni un actions.ts de module", () => {
    expect(importersOf("src/modules/wishlist/service")).toEqual([SCREEN]);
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
