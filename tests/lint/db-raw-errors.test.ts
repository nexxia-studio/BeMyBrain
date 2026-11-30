import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

// Verrou BRAIN-56 : une erreur brute du pilote Postgres porte son client (hôte, mot de passe). Passée à
// `expect`, Vitest l'afficherait en entier si l'assertion échouait (incident du 2026-11-23). Les tests de
// `tests/db` n'assertent donc que sur une étiquette : `errorTag`, `refusalTag`, `outcome`, `rejectionTag`.

type RawErrorAssertion = { line: number; text: string };

// Variables qui portent d'ordinaire une erreur attrapée (filet pour les erreurs liées hors d'un catch).
const ERROR_NAME =
  "(?:e|err|error|exception|caught|thrown|reason|cause|failure|\\w+Error|\\w+Err)";

// Annotation de type facultative d'un paramètre : `(x: unknown)`, `(x: Error): Error`.
const TYPED_PARAM =
  "\\(?\\s*(\\w+)\\s*(?::\\s*[^)=]+)?\\)?\\s*(?::\\s*\\w+\\s*)?=>\\s*\\1\\s*";

const RULES: RegExp[] = [
  // Toute assertion sur un rejet : le matcher voit l'erreur brute.
  /\.rejects\b/,
  // expect(error), expect(err!), expect(err as X), expect(caught)… ; expect(errorTag(error)) n'y correspond pas.
  new RegExp(`expect\\(\\s*${ERROR_NAME}\\s*!?\\s*(?:as\\b[^)]*)?,?\\s*\\)`),
  // Erreur rendue telle quelle : .catch((e) => e), .catch((e: unknown) => e), .then(_, (x) => x)
  new RegExp(`\\.catch\\(\\s*${TYPED_PARAM}\\)`),
  new RegExp(`\\.then\\([^,]*,\\s*${TYPED_PARAM}\\)`),
  // .catch(function (x) { return x; })
  /\.catch\(\s*function\s*\w*\s*\(\s*(\w+)[^)]*\)\s*\{\s*return\s+\1\s*;?\s*\}\s*\)/,
];

// Variables liées par `catch (v)`, `.catch((v) =>` ou `.then(_, (v) =>` : syntaxique, quel que soit leur nom.
const BINDINGS: RegExp[] = [
  /\bcatch\s*\(\s*(\w+)/g,
  /\.catch\(\s*(?:async\s*)?\(?\s*(\w+)\s*[:)=,]/g,
  /\.then\([^,]*,\s*(?:async\s*)?\(?\s*(\w+)\s*[:)=,]/g,
  /\.catch\(\s*function\s*\w*\s*\(\s*(\w+)/g,
];

function boundErrorNames(flat: string): string[] {
  return [
    ...new Set(
      BINDINGS.flatMap((re) => [...flat.matchAll(re)].map((m) => m[1])),
    ),
  ];
}

const IDENTITY = new Set(RULES.slice(2));

// `const error = await p.catch((e: unknown) => e)` reste admis quand `error` n'est ensuite utilisée que
// par `expect(error instanceof X)` : un booléen, jamais l'erreur brute.
function onlyTestedWithInstanceof(flat: string, at: number): boolean {
  const declared = /(?:const|let)\s+(\w+)\s*=\s*await\s+[^;]*$/.exec(
    flat.slice(0, at),
  );
  if (!declared) return false;
  const uses = [
    ...flat.slice(at).matchAll(new RegExp(`\\b${declared[1]}\\b`, "g")),
  ];
  return (
    uses.length > 0 &&
    uses.every((use) =>
      /^\s*instanceof\b/.test(flat.slice(at + use.index + declared[1].length)),
    )
  );
}

export function findRawErrorAssertions(source: string): RawErrorAssertion[] {
  const lines = source.split("\n");
  // Source aux espaces aplatis (prettier coupe les appels sur plusieurs lignes) ; on garde le début de
  // chaque ligne pour retrouver le numéro.
  const starts: number[] = [];
  let flat = "";
  for (const text of lines) {
    starts.push(flat.length);
    flat += text.trim().startsWith("//") ? " " : `${text.trim()} `;
  }
  const lineOf = (offset: number) => {
    let line = 0;
    while (line + 1 < starts.length && starts[line + 1] <= offset) line += 1;
    return line;
  };

  const rules = [
    ...RULES,
    ...boundErrorNames(flat).map(
      (name) => new RegExp(`expect\\(\\s*${name}\\b(?!\\s*instanceof\\b)`),
    ),
  ];
  const hits = new Set<number>();
  for (const rule of rules) {
    for (const m of flat.matchAll(new RegExp(rule.source, "g"))) {
      if (IDENTITY.has(rule) && onlyTestedWithInstanceof(flat, m.index)) {
        continue;
      }
      hits.add(lineOf(m.index));
    }
  }
  return [...hits]
    .sort((x, y) => x - y)
    .map((index) => ({ line: index + 1, text: lines[index].trim() }));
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
    "const e = await insert.catch((e: unknown) => e);",
    "const e = await insert.catch((x: Error): Error => x);",
    "const e = await insert.then(_, x => x);",
    "const e = await insert.then(() => null, (x: unknown) => x);",
    "const e = await insert.catch(function (x) { return x; });",
    "const e = await insert.catch(function named(x: unknown) {\n  return x;\n});",
    "expect(error!).toBeDefined();",
    "expect(error as Error).toBeDefined();",
    "expect(\n  error as { code: string },\n).toHaveProperty('code');",
    "try { await p; } catch (boom) { expect(boom).toBeDefined(); }",
    "try { await p; } catch (boom) { expect(boom.code).toBe('x'); }",
    "const r = await p.catch((fail) => log(fail));\nexpect(fail).toBeDefined();",
    "await p.catch((oops) => {\n  expect(oops!).toBeDefined();\n});",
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
    "try { await p; } catch (boom) { expect(errorTag(boom)).toBe('x'); }",
    "try { await p; } catch (boom) { expect(refusalTag(boom)).toBe(RLS); }",
    "try { await p; } catch (boom) { expect(boom instanceof DatabaseError).toBe(true); }",
    "await p.catch((oops) => {\n  expect(\n    outcome(oops),\n  ).toBe('x');\n});",
    "const r = await p.catch((e) => errorTag(e));",
    "const error = await p.catch((e: unknown) => e);\n\nexpect(error instanceof DatabaseError).toBe(true);",
    "const r = await p.then(() => 1, (x) => errorTag(x));",
  ])("accepte : %s", (line) => {
    expect(findRawErrorAssertions(line)).toEqual([]);
  });
});

describe("verrou : tests/db", () => {
  it("aucune assertion sur une erreur brute dans tests/db", () => {
    const files = testFiles("tests/db");
    const violations = files.flatMap((file) =>
      findRawErrorAssertions(readFileSync(file, "utf8")).map(
        (found) => `${file}:${found.line}  ${found.text}`,
      ),
    );

    expect(files.length).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });
});
