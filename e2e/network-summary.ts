// Résumé réseau d'un test e2e en échec (BRAIN-119). Fonctions pures, testées dans scripts/ci/e2e-network-summary.test.ts.
// Ne garde que méthode, chemin (jamais de paramètre d'URL), statut, durée, marque RSC et heure relative au début du
// test : ni en-tête, ni corps, ni valeur de formulaire. Les navigations de la page (document ou historique) sont
// toutes listées, dans l'ordre, entre les requêtes. Le jeton d'un lien invité `/l/<jeton>` est masqué.

export const SLOW_MS = 5000;
export const MAX_LINES = 80;

export type NetEntry = {
  method: string;
  url: string;
  rsc: boolean;
  /**
   * `response` : statut ; `failed` : requête échouée ; `pending` : sans réponse à la fin du test ;
   * `navigation` : la page principale a changé d'adresse (`framenavigated`), `method` et `rsc` ignorés.
   */
  kind: "response" | "failed" | "pending" | "navigation";
  status?: number;
  failure?: string;
  ms: number;
  /** Millisecondes depuis le début du test : fin de la requête, départ d'une requête sans réponse, navigation. */
  at: number;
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

/** Vrai si la ligne mérite d'être notée : navigation, échec, sans réponse, redirection, erreur ou lenteur. */
export function isNotable(entry: NetEntry): boolean {
  if (entry.kind !== "response") return true;
  return (entry.status ?? 0) >= 300 || entry.ms > SLOW_MS;
}

export function formatEntry(entry: NetEntry): string {
  const at = `+${(entry.at / 1000).toFixed(1)} s`;
  if (entry.kind === "navigation") {
    return `${at} NAVIGATION ${safePath(entry.url)}`;
  }
  const what =
    entry.kind === "response"
      ? String(entry.status)
      : entry.kind === "failed"
        ? `ÉCHEC ${(entry.failure ?? "").slice(0, 60)}`
        : "SANS RÉPONSE";
  return `${at} ${entry.method} ${safePath(entry.url)}${entry.rsc ? " RSC" : ""} -> ${what} ${Math.round(entry.ms)} ms`;
}

export function summarize(entries: NetEntry[]): string {
  const navigations = entries.filter((e) => e.kind === "navigation").length;
  const requests = entries.length - navigations;
  const notable = entries.filter(isNotable).sort((a, b) => a.at - b.at);
  // Les dernières lignes, les plus proches de l'échec, quand il y en a trop.
  const lines = notable.slice(-MAX_LINES).map(formatEntry);
  return [
    `${requests} requêtes, ${notable.length - navigations} signalées ; ${navigations} navigations`,
    ...lines,
    "",
  ].join("\n");
}
