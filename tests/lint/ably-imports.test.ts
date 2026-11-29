import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// ADR-011 : aucun SDK Ably côté serveur (publication par `fetch`). Le SDK navigateur n'est importé que par
// src/components/shopping/ably-connection.ts (chargement différé) ; `@ably/pubsub-server` ne sert qu'aux tests.
const BROWSER_SDK = "src/components/shopping/ably-connection.ts";
const IMPORT =
  /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'](@ably\/[^"']+|ably(?:\/[^"']*)?)["']/g;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(c|m)?(j|t)sx?$/.test(entry.name) ? [path] : [];
  });
}

describe("imports du SDK Ably", () => {
  const imports = sources("src").flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(IMPORT)].map((m) => ({
      file,
      pkg: m[1]!,
    })),
  );

  it("le SDK navigateur n'est importé que par ably-connection.ts", () => {
    const outside = imports.filter(
      (i) => i.pkg.startsWith("@ably/pubsub-device") && i.file !== BROWSER_SDK,
    );

    expect(outside).toEqual([]);
  });

  it("aucun SDK Ably côté serveur : @ably/pubsub-server et ably seulement dans les tests", () => {
    const outside = imports.filter(
      (i) =>
        (i.pkg.startsWith("@ably/pubsub-server") ||
          i.pkg === "ably" ||
          i.pkg.startsWith("ably/")) &&
        !/\.test\.tsx?$/.test(i.file),
    );

    expect(outside).toEqual([]);
  });

  it("témoin : le SDK navigateur est bien repéré", () => {
    expect(imports.some((i) => i.file === BROWSER_SDK)).toBe(true);
  });
});
