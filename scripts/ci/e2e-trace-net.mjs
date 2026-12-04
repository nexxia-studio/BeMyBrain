// Résumé réseau des échecs e2e (BRAIN-119) : lit les traces Playwright gardées SUR LE RUNNER (`trace:
// "retain-on-failure"` si E2E_TRACE_SUMMARY est posée) et n'imprime que méthode, chemin, statut et durée des
// requêtes en échec, lentes (> 5 s) ou redirigées, avec la marque RSC. Jamais d'en-tête, de corps ni de paramètre
// d'URL. Une trace contient les champs remplis (mot de passe du compte e2e) : elle n'est JAMAIS envoyée en artefact.
//
// Usage : node scripts/ci/e2e-trace-net.mjs <dossier temporaire du runner>
import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const SLOW_MS = 5000;
export const MAX_LINES = 60;

/**
 * @param {string} text contenu d'un fichier `.network` (une entrée JSON par ligne)
 * @returns {{ total: number, lines: string[] }}
 */
export function summarizeNetwork(text) {
  let total = 0;
  const lines = [];
  for (const line of text.split("\n")) {
    if (!line.startsWith("{")) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const snap = entry?.snapshot;
    if (!snap?.request) continue;
    total += 1;
    const status = snap.response?.status ?? -1;
    const ms = Math.round(snap.time ?? -1);
    const failure = snap.response?._failureText;
    if (!(status >= 300 || status <= 0 || ms > SLOW_MS || failure)) continue;
    let path = "?";
    try {
      path = new URL(snap.request.url).pathname.replace(/\/l\/[^/]+/, "/l/***");
    } catch {
      // chemin inconnu
    }
    const rsc = (snap.request.headers ?? []).some(
      (h) => String(h.name).toLowerCase() === "rsc",
    )
      ? " RSC"
      : "";
    const why = failure ? ` ${String(failure).slice(0, 60)}` : "";
    lines.push(
      `${snap.request.method} ${path}${rsc} -> ${status}${why} ${ms} ms`,
    );
  }
  return { total, lines };
}

function findTraces(dir, found = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) findTraces(path, found);
    else if (name === "trace.zip") found.push(path);
  }
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = process.argv[2];
  if (!root) {
    console.error("Usage : node scripts/ci/e2e-trace-net.mjs <dossier>");
    process.exit(2);
  }
  const traces = readdirSync(root)
    .filter((n) => n.startsWith("pw-"))
    .flatMap((n) => findTraces(join(root, n)));
  console.log(`${traces.length} trace(s) d'échec`);
  for (const zip of traces) {
    console.log(`::group::${zip.split("/").slice(-2, -1)[0].slice(0, 110)}`);
    try {
      const names = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" })
        .split("\n")
        .filter((n) => n.endsWith(".network"));
      let total = 0;
      const lines = [];
      for (const name of names) {
        const text = execFileSync("unzip", ["-p", zip, name], {
          encoding: "utf8",
          maxBuffer: 1 << 28,
        });
        const part = summarizeNetwork(text);
        total += part.total;
        lines.push(...part.lines);
      }
      for (const l of lines.slice(0, MAX_LINES)) console.log(l);
      console.log(`${total} requêtes, ${lines.length} signalées`);
    } catch {
      console.log("trace illisible");
    }
    console.log("::endgroup::");
  }
}
