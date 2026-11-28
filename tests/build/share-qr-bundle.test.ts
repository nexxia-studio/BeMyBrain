// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

// Lancé par `pnpm test:build`, après `next build`. Le générateur de QR (uqr, tâche 26 de `listes`) reste côté
// serveur : un seul module l'importe, marqué `server-only`, et aucun morceau client de la build ne l'embarque.
const ROOT = process.cwd();
// Message d'erreur de uqr, présent dans tout morceau qui embarque la bibliothèque (minifiée ou non).
const UQR_FINGERPRINT = "Data too long";
const QR_MODULE = "src/modules/shopping/share-qr.ts";

function files(dir: string, keep: (name: string) => boolean): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && keep(entry.name))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)));
}

describe("générateur de QR (uqr) côté serveur seulement", () => {
  it("seul share-qr.ts importe uqr, et il est marqué server-only", () => {
    const importers = files("src", (n) => /\.tsx?$/.test(n)).filter(
      (file) =>
        !file.endsWith(".test.ts") &&
        !file.endsWith(".test.tsx") &&
        /from\s+["']uqr["']/.test(readFileSync(join(ROOT, file), "utf8")),
    );

    expect(importers).toEqual([QR_MODULE]);
    expect(readFileSync(join(ROOT, QR_MODULE), "utf8")).toMatch(
      /^import "server-only";$/m,
    );
  });

  it("aucun morceau client de la build ne contient uqr", () => {
    expect(existsSync(join(ROOT, ".next/BUILD_ID"))).toBe(true);
    const clientJs = files(".next/static", (n) => n.endsWith(".js"));
    expect(clientJs.length).toBeGreaterThan(0);

    const offenders = clientJs.filter((file) =>
      readFileSync(join(ROOT, file), "utf8").includes(UQR_FINGERPRINT),
    );

    expect(offenders).toEqual([]);
  });
});
