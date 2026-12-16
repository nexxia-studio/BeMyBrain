// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { parseAddInput, parseUpdateInput } from "./schemas";

// Verrou d'architecture (tâche 39) : `kind` et le workspace ne viennent jamais d'une entrée, `imageUrl` n'est
// écrit que par image.ts, tout accès à wishlist_items filtre sur workspaceId. Texte des sources hors tests,
// commentaires retirés.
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

describe("verrous du module wishlist", () => {
  it("aucun fichier n'écrit ni ne lit la colonne kind de wishlist_items", () => {
    for (const s of sources) {
      expect(s.text, s.name).not.toMatch(/wishlistItems\.kind/);
    }
  });

  it("l'INSERT liste exactement les colonnes accordées utiles, sans kind, image_url ni purchased_at", () => {
    const insert = /insert into \$\{wishlistItems\} \(([^)]*)\)/.exec(
      text("mutations.ts"),
    );

    expect(insert?.[1]?.split(",").map((c) => c.trim())).toEqual([
      "workspace_id",
      "title",
      "url",
      "price_cents",
      "priority",
      "category_id",
      "brand",
    ]);
  });

  it("les schémas publics n'ont aucun champ imageUrl, kind, workspaceId, purchasedAt ni id", () => {
    const fields = [...text("schemas.ts").matchAll(/new Set\(\[([^\]]*)\]\)/g)]
      .map((m) => m[1])
      .join(",");

    expect(fields).toMatch(/title/);
    expect(fields).not.toMatch(
      /image|kind|workspaceId|workspace_id|purchased|"id"|priceCents/i,
    );
    expect(text("schemas.ts")).not.toMatch(/image/i);
  });

  it("les entrées publiques refusent imageUrl (ajout et modification)", () => {
    for (const field of ["imageUrl", "image_url", "image"]) {
      expect(() =>
        parseAddInput({ title: "X", [field]: "https://exemple.com/a.png" }),
      ).toThrow();
      expect(() =>
        parseUpdateInput({ title: "X", [field]: "https://exemple.com/a.png" }),
      ).toThrow();
    }
  });

  it("seul image.ts écrit imageUrl par une valeur reçue ; mutations.ts ne le fait que pour l'effacer au changement de lien", () => {
    expect(text("image.ts")).toMatch(/set\(\{ imageUrl: image \}\)/);
    const writes = text("mutations.ts").match(/imageUrl:[^\n]*/g) ?? [];
    expect(writes.length).toBeGreaterThan(0);
    for (const w of writes) expect(w).toMatch(/case when/);
  });

  it("setItemImage filtre aussi sur le lien d'origine (forUrl)", () => {
    expect(text("image.ts")).toMatch(/eq\(wishlistItems\.url, link\)/);
  });

  it("chaque requête sur wishlistItems filtre sur workspaceId", () => {
    for (const name of ["queries.ts", "mutations.ts", "image.ts"]) {
      const code = text(name);
      const statements =
        code.match(/\.(?:from|update|delete)\(wishlistItems\)[\s\S]*?;/g) ?? [];
      expect(statements.length, name).toBeGreaterThan(0);
      for (const st of statements) {
        expect(st, name).toMatch(/wishlistItems\.workspaceId/);
      }
    }
  });

  it("aucun fichier hors tests n'appelle fetchLinkPreview avec un second argument ni n'importe ConnectTarget", () => {
    for (const root of ["src", "tests"]) {
      const files = (
        readdirSync(join(DIR, "../../..", root), {
          recursive: true,
        }) as string[]
      )
        .filter(
          (n) =>
            /\.tsx?$/.test(n) &&
            !/\.test\.tsx?$/.test(n) &&
            !n.startsWith("fixtures"),
        )
        .map((n) => join(DIR, "../../..", root, n));
      for (const file of files) {
        if (file.endsWith("wishlist/link-preview.ts")) continue;
        const code = readFileSync(file, "utf8");
        expect(code, file).not.toMatch(/\bConnectTarget\b/);
        expect(code, file).not.toMatch(
          /fetchLinkPreview\s*\(([^()]|\([^()]*\))*,/,
        );
      }
    }
  });

  it("link-preview pose rejectUnauthorized: true et ne le met jamais à false", () => {
    const code = text("link-preview.ts");

    expect(code).toMatch(/rejectUnauthorized:\s*true/);
    const values = [...code.matchAll(/rejectUnauthorized\s*:\s*(\w+)/g)].map(
      (m) => m[1],
    );
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((v) => v === "true")).toBe(true);
    expect(code).not.toMatch(/NODE_TLS_REJECT_UNAUTHORIZED/);
  });
});
