// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { describe, expect, it } from "vitest";

// `pnpm db:seed` passe par tsx, qui ne fournit ni `server-only` ni Next : scripts/seed.ts et tout ce qu'il
// importe (fichiers du projet, transitivement) ne doivent pas les importer. Le seed passe aussi par
// createStarterCategories : aucune liste de catégories recopiée.

const root = resolve(__dirname, "..");
const IMPORT = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;

function resolveLocal(spec: string, from: string): string | null {
  const base = spec.startsWith("@/")
    ? resolve(root, "src", spec.slice(2))
    : spec.startsWith(".")
      ? resolve(dirname(from), spec)
      : null;
  if (base === null) return null;
  for (const c of [
    `${base}.ts`,
    `${base}.tsx`,
    resolve(base, "index.ts"),
    base,
  ]) {
    if (existsSync(c) && /\.tsx?$/.test(c)) return c;
  }
  return null;
}

function closure(entry: string): { files: string[]; externals: string[] } {
  const files = new Set<string>();
  const externals = new Set<string>();
  const todo = [entry];
  while (todo.length > 0) {
    const file = todo.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    // Les imports `import type` s'effacent : tsx ne les charge pas.
    const source = readFileSync(file, "utf8").replace(
      /import\s+type\s[^;]*;/g,
      "",
    );
    for (const m of source.matchAll(IMPORT)) {
      const local = resolveLocal(m[1]!, file);
      if (local) todo.push(local);
      else externals.add(m[1]!);
    }
  }
  return { files: [...files], externals: [...externals] };
}

const seedPath = resolve(__dirname, "seed.ts");

describe("scripts/seed.ts (sans base)", () => {
  it("n'atteint ni server-only ni next/*, directement ou par ce qu'il importe", () => {
    const { files, externals } = closure(seedPath);

    expect(files.length).toBeGreaterThan(5);
    expect(files.some((f) => f.endsWith("starter-categories.ts"))).toBe(true);
    expect(
      externals.filter((e) => e === "server-only" || e.startsWith("next")),
    ).toEqual([]);
  });

  it("le seed passe par createStarterCategories (aucune liste recopiée)", async () => {
    const source = readFileSync(seedPath, "utf8");
    const { STARTER_CATEGORIES } =
      await import("../src/modules/tasks/starter-categories");

    expect(source).toMatch(/createStarterCategories\(/);
    expect(source).toContain("starter-categories");
    for (const name of Object.values(STARTER_CATEGORIES).flat()) {
      expect(source).not.toContain(`"${name}"`);
    }
  });
});
