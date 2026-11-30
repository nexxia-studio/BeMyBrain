// Mesure des e2e en CI (BRAIN-75) : lit les rapports JSON de Playwright (reporter `json`, un fichier par passe)
// et écrit dans $GITHUB_STEP_SUMMARY les 25 tests les plus lents et le total.
// Ne lit que titres, fichiers, projets et durées : jamais `error`, `stdout`, `stderr` ni `attachments`
// (ils peuvent porter des données de la branche ou des secrets).
// Le temps de connexion (`signIn`) n'est pas isolé par Playwright : non rapporté.
//
// Usage : node scripts/ci/e2e-durations.mjs <rapport.json>...
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const TOP = 25;

/**
 * @param {any} report rapport JSON de Playwright
 * @returns {{ title: string, durationMs: number }[]}
 */
export function collectTests(report) {
  /** @type {{ title: string, durationMs: number }[]} */
  const out = [];
  /** @param {any} suite @param {string[]} path */
  const walk = (suite, path) => {
    const here = [...path, String(suite.title ?? "")].filter(Boolean);
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const durationMs = (test.results ?? []).reduce(
          (/** @type {number} */ sum, /** @type {any} */ r) =>
            sum + (Number(r.duration) || 0),
          0,
        );
        const project = test.projectName ? ` (${test.projectName})` : "";
        out.push({
          title: `${[...here, String(spec.title ?? "")].join(" › ")}${project}`,
          durationMs,
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const suite of report?.suites ?? []) walk(suite, []);
  return out;
}

/** @param {{ title: string, durationMs: number }[]} tests @param {number} [top] */
export function renderSummary(tests, top = TOP) {
  const total = tests.reduce((sum, t) => sum + t.durationMs, 0);
  const slowest = [...tests]
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, top);
  const cell = (/** @type {string} */ s) => s.replace(/\|/g, "\\|");
  return [
    "## Durées des e2e",
    "",
    `${tests.length} tests, ${Math.round(total / 1000)} s cumulées.`,
    "",
    `| # | Test | Durée |`,
    `| --- | --- | --- |`,
    ...slowest.map(
      (t, i) =>
        `| ${i + 1} | ${cell(t.title)} | ${(t.durationMs / 1000).toFixed(1)} s |`,
    ),
    "",
  ].join("\n");
}

/** @param {string[]} files @param {Record<string, string | undefined>} env */
export function run(files, env) {
  /** @type {{ title: string, durationMs: number }[]} */
  const tests = [];
  for (const file of files) {
    try {
      tests.push(...collectTests(JSON.parse(readFileSync(file, "utf8"))));
    } catch {
      // Rapport absent (passe non lancée) ou illisible : ignoré, sans citer l'erreur.
    }
  }
  const text = tests.length
    ? renderSummary(tests)
    : "## Durées des e2e\n\nAucun rapport exploitable.\n";
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text);
  // Aussi dans le journal du job : le résumé de l'étape n'est pas lisible depuis `gh run view --log`.
  console.log(text);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  run(process.argv.slice(2), process.env);
}
