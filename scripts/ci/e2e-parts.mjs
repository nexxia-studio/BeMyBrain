// Répartition des e2e complets en parts (BRAIN-103). Playwright 1.65 ne sait découper que par nombre de tests
// (`--shard`), ce qui a donné 10,7 min contre 33 min et plus au run 46713265671 : la répartition est donc FIXE, par
// fichier, dans `scripts/ci/e2e-parts.json` (une entrée par fichier : sa part et sa durée en secondes).
//
// Mise à jour (après un run complet, ou quand un fichier est ajouté, retiré ou devient lent) :
//   1. télécharger les artefacts `blob-report-*` du run, puis
//      `PLAYWRIGHT_JSON_OUTPUT_NAME=merged.json pnpm exec playwright merge-reports --reporter=json <dossier>`
//      (les zip `report-*.zip` des artefacts, à plat dans <dossier>) ;
//   2. `node scripts/ci/e2e-parts.mjs merged.json > scripts/ci/e2e-parts.json` : durées mesurées des fichiers vus,
//      durées déjà notées gardées pour les autres (un blob manquant ne les perd pas), parts recalculées ;
//   3. relire le diff : `pnpm vitest run scripts/ci/e2e-parts.test.ts` refuse un fichier sans part, une part vide
//      ou un fichier inconnu.
// Attention : une part annulée au délai tronque ses mesures : ne reprendre que les durées d'un run dont les 4 parts ont fini
// (le kanban a été mesuré ainsi le 2026-12-02 : 742 s, run 46900992002, après avoir été une borne basse de 2500 s).
// Un fichier absent du JSON ne tourne dans AUCUNE part : le test le vérifie.
//
// Usage : node scripts/ci/e2e-parts.mjs <rapport.json>...   (écrit le nouveau JSON sur la sortie standard)
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const PARTS_FILE = join(here, "e2e-parts.json");
// Les projets de connexion (`setup-*`) tournent sur chaque part : hors répartition.
const NOT_A_PART = /\.setup\.ts$/;

/**
 * Secondes cumulées par fichier (tentatives comprises) d'un rapport JSON de Playwright.
 * Ne lit que fichiers, projets et durées.
 * @param {any} report
 * @returns {Record<string, number>}
 */
export function fileSeconds(report) {
  /** @type {Record<string, number>} */
  const ms = {};
  /** @param {any} suite */
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        if (String(test.projectName ?? "").startsWith("setup")) continue;
        const d = (test.results ?? []).reduce(
          (/** @type {number} */ s, /** @type {any} */ r) =>
            s + (Number(r.duration) || 0),
          0,
        );
        const key = `e2e/${spec.file}`;
        ms[key] = (ms[key] ?? 0) + d;
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const suite of report?.suites ?? []) walk(suite);
  return Object.fromEntries(
    Object.entries(ms).map(([k, v]) => [k, Math.round(v / 1000)]),
  );
}

/**
 * Plus long d'abord, toujours dans la part la moins chargée (heuristique LPT).
 * @param {Record<string, number>} seconds
 * @param {number} parts
 * @returns {Record<string, number>} fichier → numéro de part (1 à `parts`)
 */
export function balance(seconds, parts) {
  const load = Array.from({ length: parts }, () => 0);
  /** @type {Record<string, number>} */
  const out = {};
  const ordered = Object.entries(seconds).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  for (const [file, s] of ordered) {
    const lightest = load.indexOf(Math.min(...load));
    load[lightest] += s;
    out[file] = lightest + 1;
  }
  return out;
}

/** @returns {string[]} les fichiers e2e répartis (hors fichiers de connexion) */
export function e2eSpecFiles() {
  return readdirSync(join(root, "e2e"))
    .filter(
      (f) => f.endsWith(".ts") && f.includes(".spec.") && !NOT_A_PART.test(f),
    )
    .map((f) => `e2e/${f}`)
    .sort();
}

/**
 * @param {{ parts: number, files: Record<string, { part: number, seconds: number }> }} previous
 * @param {Record<string, number>[]} measured
 */
export function rebuild(previous, measured) {
  const known = new Set(e2eSpecFiles());
  const keys = measured.flatMap((m) => Object.keys(m));
  const unknown = keys.filter((k) => !known.has(k));
  if (keys.length === 0 || unknown.length > 0)
    throw new Error(
      `Rapport inutilisable : ${keys.length === 0 ? "aucun fichier mesuré" : `${unknown.length} chemin(s) hors de e2e/ (ex. ${unknown[0]})`}.`,
    );
  /** @type {Record<string, number>} */
  const seconds = {};
  for (const f of e2eSpecFiles()) {
    const fresh = measured.find((m) => f in m);
    seconds[f] = fresh ? fresh[f] : (previous.files[f]?.seconds ?? 60);
  }
  const part = balance(seconds, previous.parts);
  /** @type {Record<string, { part: number, seconds: number }>} */
  const files = {};
  for (const f of Object.keys(seconds).sort())
    files[f] = { part: part[f], seconds: seconds[f] };
  return { parts: previous.parts, files };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const previous = JSON.parse(readFileSync(PARTS_FILE, "utf8"));
  const reports = process.argv
    .slice(2)
    .map((p) => JSON.parse(readFileSync(p, "utf8")));
  const next = rebuild(previous, reports.map(fileSeconds));
  process.stdout.write(`${JSON.stringify(next, null, 2)}\n`);
}
