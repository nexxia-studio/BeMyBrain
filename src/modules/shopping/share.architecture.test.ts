// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Verrou d'architecture (tâche 25) : app_backend ne peut pas lire token_hash (0012) et token_ciphertext n'a
// qu'un lecteur. Texte des sources, hors tests : un nouveau fichier du module est jugé aussi.
const DIR = __dirname;
const sources = readdirSync(DIR)
  .filter((n) => /\.ts$/.test(n) && !/\.test\.ts$/.test(n))
  .map((name) => ({
    name,
    // commentaires retirés : un commentaire peut citer les colonnes
    text: readFileSync(join(DIR, name), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, ""),
  }));

/** Corps de la fonction exportée ou locale `name` (jusqu'à la fonction suivante en colonne 0). */
function body(text: string, name: string): string {
  const start = text.search(new RegExp(`function ${name}\\b`));
  if (start < 0) throw new Error("fonction introuvable");
  const rest = text.slice(start + 1);
  const end = rest.search(
    /\n(?:export )?(?:async )?function |\n\/\/ |\nexport type /,
  );
  return end < 0 ? rest : rest.slice(0, end);
}

describe("verrou de lecture des liens de partage", () => {
  it("tokenCiphertext n'est lu que par readActiveShareLink de queries.ts", () => {
    const readers = sources.filter(
      (s) =>
        s.name !== "share-token-crypto.ts" &&
        /tokenCiphertext|token_ciphertext/.test(s.text),
    );

    expect(readers.map((s) => s.name).sort()).toEqual([
      "queries.ts",
      "share.ts",
    ]);
    const queries = sources.find((s) => s.name === "queries.ts")!.text;
    const outside = queries.replace(body(queries, "readActiveShareLink"), "");
    // hors de la lecture : seul le champ du résultat (row.tokenCiphertext) apparaît, jamais le schéma
    expect(outside).not.toMatch(/shoppingShareLinks\.tokenCiphertext/);
  });

  it("share.ts n'écrit token_ciphertext que dans l'INSERT de insertLink", () => {
    const share = sources.find((s) => s.name === "share.ts")!.text;
    const outside = share.replace(body(share, "insertLink"), "");

    expect(outside).not.toMatch(/token_ciphertext|tokenCiphertext/);
  });

  it("aucun select() ni returning() sans colonnes sur shopping_share_links", () => {
    for (const s of sources) {
      expect(s.text, s.name).not.toMatch(/\.select\(\s*\)/);
      expect(s.text, s.name).not.toMatch(/\.returning\(\s*\)/);
    }
  });

  it("tokenHash n'est jamais sélectionné ni renvoyé (seulement inséré)", () => {
    for (const s of sources) {
      expect(s.text, s.name).not.toMatch(/shoppingShareLinks\.tokenHash/);
    }
    const share = sources.find((s) => s.name === "share.ts")!.text;
    expect(share.match(/token_hash/g)?.length).toBe(1);
  });
});

describe("ordre des verrous des écritures de lien", () => {
  const share = sources.find((s) => s.name === "share.ts")!.text;

  it.each(["createShareLink", "regenerateShareLink", "revokeShareLink"])(
    "%s prend lockList( avant toute écriture sur shopping_share_links",
    (name) => {
      const text = body(share, name);
      const lock = text.indexOf("lockList(");
      const writes = ["revokeActive(", "insertLink("]
        .map((w) => text.indexOf(w))
        .filter((i) => i >= 0);

      expect(lock).toBeGreaterThanOrEqual(0);
      expect(writes.length).toBeGreaterThan(0);
      for (const w of writes) expect(lock).toBeLessThan(w);
    },
  );
});
