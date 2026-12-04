// Nettoyage des blobs Playwright avant leur envoi en artefact (dépôt public : les artefacts sont lisibles par
// quiconque ouvre le run, et `::add-mask::` ne les protège pas). Playwright journalise les valeurs des `fill`
// (courriel et mot de passe du compte e2e) et les captures ARIA des échecs (courriel, URL /l/<jeton>).
//
// Pour chaque *.zip du dossier : dézippe, remplace dans chaque fichier texte les valeurs sensibles (celles de
// l'environnement, plus des motifs : URL postgres, hôtes ep-…, /l/<jeton>, cookies et en-têtes de session) par
// `***`, rezippe, puis VÉRIFIE que rien de sensible ne reste. Échec fermé : toute anomalie (zip illisible,
// valeur restante, fichier binaire qui la contient, variable obligatoire absente) lève une erreur SANS afficher
// la valeur ; l'étape échoue et l'artefact n'est pas envoyé.
//
// Formes cherchées : brute, échappée JSON et encodée URL (nettoyées) ; base64 et base64url (VÉRIFIÉES seulement :
// si l'une est trouvée, échec fermé, pas de masquage). Un lien symbolique dans le blob est refusé. Un fichier binaire (octet nul) n'est pas modifié : s'il contient une valeur, c'est un échec.
// Dépendances : aucune (CLI `zip` et `unzip` du système, présentes sur ubuntu-latest).
//
// Usage : node scripts/ci/scrub-blob.mjs <dossier-de-blobs>
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const MASK = "***";

/** Variables dont la valeur ne doit jamais figurer dans un artefact. Les trois premières sont obligatoires. */
export const REQUIRED_VARS = [
  "E2E_USER_EMAIL",
  "E2E_USER_PASSWORD",
  "SEED_OWNER_USER_ID",
];
export const OPTIONAL_VARS = [
  "DATABASE_URL",
  "DATABASE_AUTHENTICATED_URL",
  "DATABASE_GUEST_URL",
  "NEON_AUTH_COOKIE_SECRET",
  "SHARE_TOKEN_KEY",
];

const PATTERNS = [
  [/postgres(?:ql)?:\/\/[^\s"'\\<>]*/g, MASK],
  [/(?<![A-Za-z0-9-])ep-[a-z0-9-]+[a-z0-9.-]*/g, MASK],
  [/\/l\/[A-Za-z0-9_-]{20,}/g, `/l/${MASK}`],
  // Cookie nommé neon-auth… (en-tête Cookie / Set-Cookie, ligne de storageState).
  [/([\w.-]*neon-auth[\w.-]*)=[^;"\\\s,]+/g, `$1=${MASK}`],
  [
    /("name"\s*:\s*"[^"]*neon-auth[^"]*"\s*,\s*"value"\s*:\s*")(?:[^"\\]|\\.)*(")/g,
    `$1${MASK}$2`,
  ],
  // En-têtes de session (format { name, value } de Playwright, ou clé directe).
  [
    /("name"\s*:\s*"(?:cookie|set-cookie|authorization)"\s*,\s*"value"\s*:\s*")(?:[^"\\]|\\.)*(")/gi,
    `$1${MASK}$2`,
  ],
  [
    /("(?:cookie|set-cookie|authorization)"\s*:\s*")(?:[^"\\]|\\.)*(")/gi,
    `$1${MASK}$2`,
  ],
];

/** Formes sous lesquelles une valeur peut apparaître : brute, échappée JSON, encodée URL. */
function variants(value) {
  return [
    ...new Set([
      value,
      JSON.stringify(value).slice(1, -1),
      encodeURIComponent(value),
    ]),
  ].filter((v) => v.length > 0);
}

/**
 * Formes base64 (standard et url) d'une valeur, aux trois alignements possibles dans un flux base64, sans les
 * caractères de bord qui dépendent des octets voisins. Sert à la vérification seulement.
 * @param {string} value
 */
export function base64Forms(value) {
  const out = new Set();
  for (let offset = 0; offset < 3; offset += 1) {
    const raw = Buffer.concat([Buffer.alloc(offset, 0x78), Buffer.from(value)]);
    const std = raw.toString("base64").replace(/=+$/, "");
    const skip = [0, 2, 3][offset];
    const drop = [0, 2, 3][raw.length % 3];
    const core = std.slice(skip, std.length - drop);
    if (core.length < 8) continue;
    out.add(core);
    out.add(core.replace(/\+/g, "-").replace(/\//g, "_"));
  }
  return [...out];
}

/** @param {Record<string, string | undefined>} env */
export function collectSecrets(env) {
  const missing = REQUIRED_VARS.filter((name) => !env[name]);
  if (missing.length > 0) {
    // Les noms seulement, jamais les valeurs.
    throw new Error(`Variables obligatoires absentes : ${missing.join(", ")}.`);
  }
  const values = [...REQUIRED_VARS, ...OPTIONAL_VARS]
    .map((name) => env[name])
    .filter((v) => typeof v === "string" && v.length > 0);
  return [...new Set(values.flatMap(variants))].sort(
    (a, b) => b.length - a.length,
  );
}

/** @param {string} text @param {string[]} secrets */
export function scrubText(text, secrets) {
  let out = text;
  for (const secret of secrets) out = out.split(secret).join(MASK);
  for (const [pattern, replacement] of PATTERNS)
    out = out.replace(pattern, replacement);
  return out;
}

/** Vrai si le texte est déjà propre : plus aucune valeur, et le nettoyage ne change plus rien. */
export function isClean(text, secrets) {
  return (
    !secrets.some((s) => text.includes(s)) && scrubText(text, secrets) === text
  );
}

/** Signature d'un zip (PK\x03\x04) ; un zip vide commence par PK\x05\x06. */
function isNestedZip(buffer) {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
      (buffer[2] === 0x05 && buffer[3] === 0x06))
  );
}

function listFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink())
      throw new Error("Lien symbolique refusé dans le blob.");
    if (entry.isDirectory()) out.push(...listFiles(path));
    else if (entry.isFile()) out.push(path);
  }
  return out;
}

/**
 * Nettoie un blob en place. Retourne le nombre de fichiers modifiés.
 * @param {string} zipPath @param {string[]} secrets
 */
export function scrubBlob(zipPath, secrets) {
  const work = mkdtempSync(join(tmpdir(), "scrub-blob-"));
  const next = `${zipPath}.clean`;
  try {
    rmSync(next, { force: true });
    try {
      execFileSync("unzip", ["-q", "-o", zipPath, "-d", work], {
        stdio: "ignore",
      });
    } catch {
      throw new Error("Blob illisible (unzip a échoué).");
    }
    let changed = 0;
    for (const file of listFiles(work)) {
      const buffer = readFileSync(file);
      // Un zip imbriqué est une trace Playwright (pièce jointe copiée par le reporter blob) : ses données sont
      // compressées, donc invisibles à la recherche de valeurs, et elle contient les champs remplis (mot de passe
      // compris). Retirée du blob, jamais envoyée.
      if (isNestedZip(buffer)) {
        rmSync(file);
        changed += 1;
        continue;
      }
      if (buffer.includes(0)) {
        if (secrets.some((s) => buffer.includes(s))) {
          throw new Error(
            "Un fichier binaire du blob contient une valeur sensible.",
          );
        }
        continue;
      }
      const text = buffer.toString("utf8");
      const cleaned = scrubText(text, secrets);
      if (cleaned !== text) {
        writeFileSync(file, cleaned);
        changed += 1;
      }
    }
    // Vérification sur ce qui sera réellement envoyé : rezip, puis relecture complète.
    try {
      execFileSync("zip", ["-q", "-r", "-X", "-D", next, "."], {
        cwd: work,
        stdio: "ignore",
      });
    } catch {
      throw new Error("Blob impossible à rezipper (zip a échoué).");
    }
    verifyBlob(next, secrets);
    renameSync(next, zipPath);
    return changed;
  } finally {
    rmSync(work, { recursive: true, force: true });
    rmSync(next, { force: true });
  }
}

/** Relit un blob (décompressé à part) : lève une erreur sans afficher de valeur si quelque chose reste. */
export function verifyBlob(zipPath, secrets) {
  const check = mkdtempSync(join(tmpdir(), "verify-blob-"));
  const encoded = secrets.flatMap(base64Forms);
  try {
    try {
      execFileSync("unzip", ["-q", "-o", zipPath, "-d", check], {
        stdio: "ignore",
      });
    } catch {
      throw new Error("Blob nettoyé illisible.");
    }
    for (const file of listFiles(check)) {
      const buffer = readFileSync(file);
      if (isNestedZip(buffer)) throw new Error("Zip imbriqué restant (trace).");
      if (buffer.includes(0)) {
        if ([...secrets, ...encoded].some((s) => buffer.includes(s)))
          throw new Error("Valeur sensible restante (fichier binaire).");
        continue;
      }
      const text = buffer.toString("utf8");
      if (!isClean(text, secrets) || encoded.some((s) => text.includes(s)))
        throw new Error("Valeur sensible restante après nettoyage.");
    }
  } finally {
    rmSync(check, { recursive: true, force: true });
  }
}

/** @param {string} dir @param {Record<string, string | undefined>} env */
export function scrubDirectory(dir, env) {
  const secrets = collectSecrets(env);
  const blobs = readdirSync(dir)
    .filter((n) => n.endsWith(".zip"))
    .map((n) => join(dir, n))
    .filter((p) => statSync(p).isFile());
  for (const blob of blobs) scrubBlob(blob, secrets);
  return blobs.length;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("Usage : node scripts/ci/scrub-blob.mjs <dossier>");
    process.exit(2);
  }
  try {
    const count = scrubDirectory(dir, process.env);
    console.log(`${count} blob(s) nettoyé(s) et vérifié(s).`);
  } catch (error) {
    // Message fixe de notre code : jamais d'objet d'erreur brut.
    console.error(
      `::error::Nettoyage des blobs échoué : ${error instanceof Error ? error.message : "erreur inconnue"}`,
    );
    process.exit(1);
  }
}
