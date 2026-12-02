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
