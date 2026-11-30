// @vitest-environment node
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { collectTests, renderSummary, run } from "./e2e-durations.mjs";

// Rapport JSON de Playwright, réduit à ce que le script lit ; `error`, `attachments` et `stdout` sont
// présents exprès pour prouver qu'ils ne sortent jamais.
const report = {
  suites: [
    {
      title: "todo.spec.ts",
      file: "todo.spec.ts",
      specs: [
        {
          title: "ajoute une tâche",
          file: "todo.spec.ts",
          tests: [
            {
              projectName: "desktop",
              results: [
                {
                  duration: 1200,
                  error: { message: "SECRET-ERREUR postgres://x" },
                  stdout: [{ text: "SECRET-STDOUT" }],
                  attachments: [{ path: "/secret/capture.png" }],
                },
              ],
            },
          ],
        },
      ],
      suites: [
        {
          title: "groupe",
          file: "todo.spec.ts",
          specs: [
            {
              title: "lent",
              file: "todo.spec.ts",
              tests: [
                {
                  projectName: "mobile",
                  results: [{ duration: 3000 }, { duration: 500 }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

describe("durées des e2e", () => {
  it("aplatit les tests avec fichier, titres de groupe, projet et somme des essais", () => {
    const tests = collectTests(report);

    expect(tests).toEqual([
      { title: "todo.spec.ts › ajoute une tâche (desktop)", durationMs: 1200 },
      { title: "todo.spec.ts › groupe › lent (mobile)", durationMs: 3500 },
    ]);
  });

  it("classe du plus lent au plus rapide, limité à 25, avec le total", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      title: `t${i}`,
      durationMs: i * 1000,
    }));

    const text = renderSummary(many, 25);

    expect(text.match(/^\| \d+ \|/gm)).toHaveLength(25);
    expect(text.indexOf("t29")).toBeLessThan(text.indexOf("t28"));
    expect(text).not.toContain("t4 ");
    expect(text).toContain("435 s");
  });

  it("n'écrit jamais d'erreur, de sortie ni de pièce jointe", () => {
    const dir = mkdtempSync(join(tmpdir(), "e2e-durations-"));
    const json = join(dir, "a.json");
    const summary = join(dir, "summary.md");
    writeFileSync(json, JSON.stringify(report));

    run([json], { GITHUB_STEP_SUMMARY: summary });

    const out = readFileSync(summary, "utf8");
    expect(out).toContain("ajoute une tâche");
    expect(out).not.toMatch(/SECRET|postgres|capture/);
  });

  it("ignore un rapport absent ou illisible sans lever d'erreur", () => {
    const dir = mkdtempSync(join(tmpdir(), "e2e-durations-"));
    const bad = join(dir, "bad.json");
    const summary = join(dir, "summary.md");
    writeFileSync(bad, "{pas du json");

    run([join(dir, "absent.json"), bad], { GITHUB_STEP_SUMMARY: summary });

    expect(readFileSync(summary, "utf8")).toContain("Aucun rapport");
  });
});
