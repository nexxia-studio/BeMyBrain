// Nettoyage du journal de `next start` avant son envoi en artefact (BRAIN-119 ; dépôt public : un artefact est
// lisible par quiconque ouvre le run, `::add-mask::` ne le protège pas). Réutilise le nettoyage des blobs (valeurs
// de l'environnement sous leurs trois formes, URL postgres, hôtes ep-…, /l/<jeton>, cookies de session) et y ajoute
// les courriels, les jetons JWT et les en-têtes Bearer. Échec fermé : variable obligatoire absente, ou texte
// encore sensible après nettoyage → erreur sans afficher la valeur, aucun fichier de sortie.
//
// Usage : node scripts/ci/scrub-server-log.mjs <journal-entrée> <journal-sortie>
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { collectSecrets, isClean, scrubText } from "./scrub-blob.mjs";

const MASK = "***";
const EXTRA_PATTERNS = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, MASK],
  [/eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.?[A-Za-z0-9_-]*/g, MASK],
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, `$1${MASK}`],
  // Erreur brute du pilote Postgres (`password: 'npg_…'`) et mots de passe Neon isolés.
  [/(password[^:=\n]{0,20}[:=]\s*)['"]?[^\s,'"}]+['"]?/gi, `$1${MASK}`],
  [/npg_[A-Za-z0-9]+/g, MASK],
];

/** @param {string} text @param {string[]} secrets */
export function scrubServerLog(text, secrets) {
  let out = scrubText(text, secrets);
  for (const [pattern, replacement] of EXTRA_PATTERNS)
    out = out.replace(pattern, replacement);
  // Deux passes : un masque posé par un motif ne doit pas en révéler un autre.
  out = scrubText(out, secrets);
  if (!isClean(out, secrets)) throw new Error("texte encore sensible");
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) {
    console.error(
      "Usage : node scripts/ci/scrub-server-log.mjs <entrée> <sortie>",
    );
    process.exit(2);
  }
  try {
    const secrets = collectSecrets(process.env);
    writeFileSync(output, scrubServerLog(readFileSync(input, "utf8"), secrets));
    console.log("Journal du serveur nettoyé et vérifié.");
  } catch (error) {
    console.error(
      `::error::Nettoyage du journal du serveur échoué : ${error instanceof Error ? error.message : "erreur inconnue"}`,
    );
    process.exit(1);
  }
}
