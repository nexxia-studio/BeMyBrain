// @vitest-environment node
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [entry.name],
  );
}

describe("route /l/*", () => {
  it("n'a aucun loading.tsx : le flux partirait en 200 avant le notFound() de la page (gotcha)", () => {
    const root = join(process.cwd(), "src/app/l");

    expect(
      files(root).filter((name) => /^loading\.[jt]sx?$/.test(name)),
    ).toEqual([]);
  });
});
