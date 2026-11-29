// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Verrou d'architecture (tâche 38) : `kind` et le workspace ne viennent jamais d'une entrée, tout accès à
// bucket_items filtre sur workspaceId. Texte des sources hors tests, commentaires retirés.
const DIR = __dirname;
const sources = readdirSync(DIR)
  .filter((n) => /\.ts$/.test(n) && !/\.test\.ts$/.test(n))
  .map((name) => ({
    name,
    text: readFileSync(join(DIR, name), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, ""),
  }));
const text = (name: string) => sources.find((s) => s.name === name)!.text;

describe("verrous du module bucket", () => {
  it("aucun fichier n'écrit ni ne lit la colonne kind de bucket_items", () => {
    for (const s of sources) {
      expect(s.text, s.name).not.toMatch(/bucketItems\.kind/);
    }
  });

  it("l'INSERT liste exactement les colonnes accordées, sans kind ni done_at", () => {
    const insert = /insert into \$\{bucketItems\} \(([^)]*)\)/.exec(
      text("mutations.ts"),
    );

    expect(insert?.[1]?.split(",").map((c) => c.trim())).toEqual([
      "workspace_id",
      "title",
      "category_id",
      "due_on",
    ]);
  });

  it("les entrées validées n'acceptent ni workspaceId, ni kind, ni doneAt", () => {
    const fields = [...text("schemas.ts").matchAll(/new Set\(\[([^\]]*)\]\)/g)]
      .map((m) => m[1])
      .join(",");

    expect(fields).toMatch(/title/);
    expect(fields).not.toMatch(/workspaceId|kind|doneAt|workspace_id/);
  });

  it("chaque requête sur bucketItems filtre sur workspaceId", () => {
    for (const name of ["queries.ts", "mutations.ts"]) {
      const code = text(name);
      const statements =
        code.match(/\.(?:from|update|delete)\(bucketItems\)[\s\S]*?;/g) ?? [];
      expect(statements.length, name).toBeGreaterThan(0);
      for (const st of statements) {
        expect(st, name).toMatch(/bucketItems\.workspaceId/);
      }
    }
  });
});
