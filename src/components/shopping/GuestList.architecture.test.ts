import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Graphe d'imports statique de GuestList (alias @/ et chemins relatifs) : aucun fichier « use server » de
// `src/app/(app)` ne doit y figurer, sinon ses références entrent dans le bundle de /l/<jeton>.
const ROOT = resolve(process.cwd(), "src");
const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
const IMPORT =
  /(?:import|export)\s[^"']*?from\s+["']([^"']+)["']|import\s+["']([^"']+)["']/g;

function resolveImport(from: string, source: string): string | null {
  const base = source.startsWith("@/")
    ? resolve(ROOT, source.slice(2))
    : source.startsWith(".")
      ? resolve(dirname(from), source)
      : null;
  if (base === null) return null;
  for (const ext of EXTENSIONS) {
    const file = base + ext;
    if (/\.(ts|tsx)$/.test(file) && existsSync(file)) return file;
  }
  return null;
}

function graph(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    for (const match of code.matchAll(IMPORT)) {
      const next = resolveImport(file, match[1] ?? match[2]);
      if (next !== null) queue.push(next);
    }
  }
  return seen;
}

describe("architecture de GuestList", () => {
  const files = graph(resolve(ROOT, "components/shopping/GuestList.tsx"));

  it("le graphe est exploré (témoin : QuickAddField et SavingStatus y sont)", () => {
    const names = [...files].map((f) => f.slice(ROOT.length));
    expect(names).toContain("/components/shopping/QuickAddField.tsx");
    expect(names).toContain("/components/shopping/SavingStatus.tsx");
  });

  it("aucun fichier de src/app/(app) n'est atteignable depuis GuestList", () => {
    const owner = [...files].filter((f) => f.includes("/app/(app)/"));
    expect(owner.map((f) => f.slice(ROOT.length))).toEqual([]);
  });

  it("aucun fichier « use server » du propriétaire dans le graphe", () => {
    const offenders = [...files].filter(
      (f) =>
        /^\s*["']use server["']/m.test(readFileSync(f, "utf8")) &&
        f.includes("/(app)/"),
    );
    expect(offenders).toEqual([]);
  });
});
