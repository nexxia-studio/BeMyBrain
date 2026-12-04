// Résumé réseau d'un test e2e en échec (BRAIN-119). Fonctions pures, testées dans scripts/ci/e2e-network-summary.test.ts.
// Ne garde que méthode, chemin (jamais de paramètre d'URL), statut, durée et la marque RSC : ni en-tête, ni corps,
// ni valeur de formulaire. Le jeton d'un lien invité `/l/<jeton>` est masqué.

export const SLOW_MS = 5000;
export const MAX_LINES = 80;

export type NetEntry = {
  method: string;
  url: string;
  rsc: boolean;
  /** `response` : statut ; `failed` : requête échouée ; `pending` : sans réponse à la fin du test. */
  kind: "response" | "failed" | "pending";
  status?: number;
  failure?: string;
  ms: number;
};

export function safePath(url: string): string {
  let path = "?";
  try {
    path = new URL(url).pathname;
  } catch {
    // chemin inconnu
  }
  return path.replace(/\/l\/[^/]+/g, "/l/***");
}

/** Vrai si la requête mérite d'être notée : échec, sans réponse, redirection, erreur ou lenteur. */
export function isNotable(entry: NetEntry): boolean {
  if (entry.kind !== "response") return true;
  return (entry.status ?? 0) >= 300 || entry.ms > SLOW_MS;
}

export function formatEntry(entry: NetEntry): string {
  const what =
    entry.kind === "response"
      ? String(entry.status)
      : entry.kind === "failed"
        ? `ÉCHEC ${(entry.failure ?? "").slice(0, 60)}`
        : "SANS RÉPONSE";
  return `${entry.method} ${safePath(entry.url)}${entry.rsc ? " RSC" : ""} -> ${what} ${Math.round(entry.ms)} ms`;
}

export function summarize(entries: NetEntry[]): string {
  const notable = entries.filter(isNotable);
  const lines = notable.slice(0, MAX_LINES).map(formatEntry);
  return [
    `${entries.length} requêtes, ${notable.length} signalées`,
    ...lines,
    "",
  ].join("\n");
}
