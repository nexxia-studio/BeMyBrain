import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

// Verrou BRAIN-56 : une erreur brute du pilote Postgres porte son client (hôte, mot de passe). Passée à
// `expect`, Vitest l'afficherait en entier si l'assertion échouait (incident du 2026-11-23). Les tests de
// `tests/db` n'assertent donc que sur une étiquette : `errorTag`, `refusalTag`, `outcome`, `rejectionTag`.

export type RawErrorAssertion = { line: number; text: string };

// Variables qui portent d'ordinaire une erreur attrapée.
const ERROR_NAME =
  "(?:e|err|error|exception|caught|thrown|reason|cause|failure|\\w+Error|\\w+Err)";

const RULES: RegExp[] = [
  // Toute assertion sur un rejet : le matcher voit l'erreur brute.
  /\.rejects\b/,
  // expect(error), expect(err as X), expect(caught)… ; expect(errorTag(error)) n'y correspond pas.
  new RegExp(`expect\\(\\s*${ERROR_NAME}\\s*(?:as\\b[^)]*)?\\)`),
  // Erreur rendue telle quelle par un catch d'identité : .catch((e) => e), .catch(e => e)
  /\.catch\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1\s*\)/,
];

export function findRawErrorAssertions(source: string): RawErrorAssertion[] {
  const found: RawErrorAssertion[] = [];
  source.split("\n").forEach((text, index) => {
    if (text.trim().startsWith("//")) return;
    if (RULES.some((rule) => rule.test(text))) {
      found.push({ line: index + 1, text: text.trim() });
    }
  });
  return found;
}

function testFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return testFiles(path);
    return entry.name.endsWith(".test.ts")
      ? [relative(process.cwd(), path)]
      : [];
  });
}

describe("verrou : aucune erreur brute dans les assertions : formes refusées", () => {
  it.each([
    "await expect(insert).rejects.toMatchObject({ code: CHECK_VIOLATION });",
    "await expect(insert).rejects.toEqual(expect.anything());",
    "await expect(insert).rejects.toStrictEqual(boom);",
    "await expect(insert).rejects.toThrow();",
    "await expect(insert).rejects.toThrowError(/x/);",
    "expect(error).toMatchObject({ code: '23505' });",
    "expect(err).toBeInstanceOf(Error);",
    "expect(e).toBeDefined();",
    "expect(caught as { code: string }).toHaveProperty('code');",
    "expect(dbError).toBe(x);",
    "const e = await insert.catch((e) => e);",
    "const e = await insert.catch(x => x);",
  ])("refuse : %s", (line) => {
    expect(findRawErrorAssertions(line)).toHaveLength(1);
  });

  it("donne le numéro de ligne", () => {
    const source = "const a = 1;\nawait expect(p).rejects.toThrow();\n";
    expect(findRawErrorAssertions(source)).toEqual([
      { line: 2, text: "await expect(p).rejects.toThrow();" },
    ]);
  });
});

describe("verrou : aucune erreur brute dans les assertions : formes acceptées", () => {
  it.each([
    "expect(errorTag(error)).toBe('23505');",
    "expect(refusalTag(error)).toBe(RLS_REFUSAL);",
    "expect(await outcome(tagged(insert))).toBe(RLS_REFUSAL);",
    "expect(await rejectionTag(insert)).toBe(CHECK_VIOLATION);",
    "expect(error instanceof DatabaseError).toBe(true);",
    "expect(() => build()).not.toThrow();",
    "// await expect(p).rejects.toThrow();",
    "const rows = await p.catch(() => []);",
  ])("accepte : %s", (line) => {
    expect(findRawErrorAssertions(line)).toEqual([]);
  });
});

describe("verrou : tests/db", () => {
  it("aucune assertion sur une erreur brute dans tests/db", () => {
    const violations = testFiles("tests/db").flatMap((file) =>
      findRawErrorAssertions(readFileSync(file, "utf8")).map(
        (found) => `${file}:${found.line}  ${found.text}`,
      ),
    );

    expect(violations).toEqual([]);
  });
});
