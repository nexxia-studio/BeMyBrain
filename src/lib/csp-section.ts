// Section de CSP d'un chemin (spec listes-navigation). Module sans zod ni import serveur : importable côté client.
// `lists` : `/lists` et ses sous-chemins ; `default` : tout le reste. La page invitée `/l/<jeton>` est hors
// mécanisme (le proxy la reconnaît par `isGuestPath`, elle n'a jamais de section).
export type CspSection = "lists" | "default";

// Chemin brut tel que Next le passe au proxy : aucun décodage ni normalisation ici. Segments limités à
// [A-Za-z0-9_-] : `%`, `.`, `\\`, `//` et la casse différente sont refusés, jamais interprétés (un chemin
// déguisé reçoit la CSP de base, la plus stricte).
const LISTS_PATH = /^\/lists(?:\/[A-Za-z0-9_-]+)*\/?$/;

export function cspSection(pathname: string): CspSection {
  return LISTS_PATH.test(pathname) ? "lists" : "default";
}

// En-tête de requête interne : le proxy y pose la section de chaque requête non invitée, toujours écrasée
// (comme le marqueur de nonce), et la retire sur la page invitée. Le layout racine le lit.
export const CSP_SECTION_HEADER = "x-bmb-csp-section";

// Valeur reconnue ou undefined (absente, inconnue) : le layout n'écrit rien dans ce cas.
export function parseCspSection(
  value: string | null | undefined,
): CspSection | undefined {
  return value === "lists" || value === "default" ? value : undefined;
}

// Vrai si le document ne peut pas servir ce chemin : marqueur absent ou inconnu, ou section différente.
// Le chemin est celui de usePathname(), passé tel quel (jamais décodé).
export function documentSectionMismatch(
  documentSection: string | null | undefined,
  pathname: string,
): boolean {
  const parsed = parseCspSection(documentSection);
  return parsed === undefined || parsed !== cspSection(pathname);
}
