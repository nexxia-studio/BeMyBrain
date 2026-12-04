// Nettoyage du journal de `next start` avant son envoi en artefact (BRAIN-119 ; dépôt public : un artefact est
// lisible par quiconque ouvre le run, `::add-mask::` ne le protège pas). Réutilise le nettoyage des blobs (valeurs
// de l'environnement sous leurs trois formes, URL postgres, hôtes ep-…, /l/<jeton>, cookies de session) et y ajoute
// les courriels, les jetons JWT et les en-têtes Bearer. Échec fermé : variable obligatoire absente, ou texte
// encore sensible après nettoyage → erreur sans afficher la valeur, aucun fichier de sortie.
//
// Usage : node scripts/ci/scrub-server-log.mjs <journal-entrée> <journal-sortie>
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import {
  base64Forms,
  collectSecrets,
  isClean,
  scrubText,
  variants,
} from "./scrub-blob.mjs";

const MASK = "***";
const EXTRA_PATTERNS = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, MASK],
  [/eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.?[A-Za-z0-9_-]*/g, MASK],
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, `$1${MASK}`],
  // Erreur brute du pilote Postgres (`password: 'npg_…'`) et mots de passe Neon isolés.
  // Valeur éventuellement dans du JSON échappé (`{\"password\":\"…\"}`).
  [/(password\\?["']?\s*[:=]\s*\\?["']?)[^\s,'"}\\]+/gi, `$1${MASK}`],
  [/npg_[A-Za-z0-9]+/g, MASK],
  // Hôte Neon après une URL encodée (%2F, %40, %3D) : le motif de base exige un bord non alphanumérique.
  [/(?<=%(?:2F|40|3D))ep-[a-z0-9-]+[a-z0-9.-]*/gi, MASK],
];

/** Variables d'URL de l'environnement dont la valeur, et le mot de passe qu'elle porte, ne doivent pas sortir. */
const URL_VARS = [
  "DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
  "DATABASE_AUTHENTICATED_URL",
  "DATABASE_GUEST_URL",
  "NEON_AUTH_BASE_URL",
  "NEON_AUTH_JWKS_URL",
  "NEON_AUTH_ISSUER",
  "NEON_AUTH_AUDIENCE",
];

/**
 * Secrets propres au journal : valeurs des variables d'URL (trois formes) et mot de passe de chaque URL de base
 * (le mot de passe d'`app_guest`, hexadécimal, n'a pas de préfixe reconnaissable).
 * @param {Record<string, string | undefined>} env
 */
export function extraSecrets(env) {
  const values = [];
  for (const name of URL_VARS) {
    const value = env[name];
    if (!value) continue;
    values.push(value);
    try {
      const { password } = new URL(value);
      if (password) values.push(decodeURIComponent(password), password);
    } catch {
      // pas une URL : la valeur brute suffit
    }
  }
  return [...new Set(values.flatMap(variants))].filter((v) => v.length >= 6);
}

/** @param {string} text @param {string[]} secrets */
export function scrubServerLog(text, secrets) {
  let out = scrubText(text, secrets);
  for (const [pattern, replacement] of EXTRA_PATTERNS)
    out = out.replace(pattern, replacement);
  // Deux passes : un masque posé par un motif ne doit pas en révéler un autre.
  out = scrubText(out, secrets);
  if (!isClean(out, secrets)) throw new Error("texte encore sensible");
  // Comme `verifyBlob` : une valeur restante sous forme base64 (en-tête Basic, cookie) → échec fermé.
  if (secrets.flatMap(base64Forms).some((form) => out.includes(form)))
    throw new Error("valeur sensible restante (base64)");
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
    const secrets = [
      ...new Set([
        ...collectSecrets(process.env),
        ...extraSecrets(process.env),
      ]),
    ].sort((a, b) => b.length - a.length);
    writeFileSync(output, scrubServerLog(readFileSync(input, "utf8"), secrets));
    console.log("Journal du serveur nettoyé et vérifié.");
  } catch (error) {
    console.error(
      `::error::Nettoyage du journal du serveur échoué : ${error instanceof Error ? error.message : "erreur inconnue"}`,
    );
    process.exit(1);
  }
}
