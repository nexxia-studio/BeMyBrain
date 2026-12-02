// Compte e2e de la CI (BRAIN-75, tâche 2) : sur la branche Neon éphémère, crée un compte par l'API Better Auth de
// Neon Auth, lit son id dans neon_auth."user" (SQL sur HTTP avec l'URL propriétaire, sans pilote), puis publie
// dans $GITHUB_ENV, après ::add-mask:: : E2E_USER_EMAIL, E2E_USER_PASSWORD et SEED_OWNER_USER_ID.
// Le workspace n'est PAS créé ici : l'étape suivante lance `pnpm exec tsx scripts/seed.ts` (il lit
// SEED_OWNER_USER_ID et DATABASE_URL, l'URL propriétaire de la branche), c'est le plus simple et la logique reste unique.
// Refuse de tourner hors GitHub Actions (les lignes ::add-mask:: imprimeraient le secret en clair).
//
// Usage : node scripts/ci/e2e-account.mjs --owner-env <VAR> [--origin <origine>] [--email-domain <domaine>] [--part <n>]
// Variables : GITHUB_ACTIONS, GITHUB_ENV, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, NEON_AUTH_BASE_URL, et la variable nommée par --owner-env.
// Messages : jamais d'hôte, d'URL, de mot de passe, de corps de réponse ni d'erreur brute.
import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const RUN_ID = /^[A-Za-z0-9-]{1,40}$/;
const DOMAIN = /^[a-z0-9]([a-z0-9.-]{0,60}[a-z0-9])?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PART = /^[0-9]{1,2}$/;
const ORIGIN = /^https?:\/\/[A-Za-z0-9.:-]+$/;

/**
 * @param {string} runId @param {string} domain
 * @param {string} [attempt] tentative du job (relance : même run, autre e-mail)
 * @param {string} [part] part de la matrice e2e (un courriel distinct par part)
 */
export function buildEmail(runId, domain, attempt = "1", part = undefined) {
  if (!RUN_ID.test(runId)) throw new Error("Identifiant de run refusé.");
  if (!RUN_ID.test(attempt)) throw new Error("Tentative de run refusée.");
  if (!DOMAIN.test(domain)) throw new Error("Domaine d'e-mail refusé.");
  if (part !== undefined && !PART.test(part))
    throw new Error("Part de la matrice refusée.");
  return `e2e-${runId}-${attempt}${part === undefined ? "" : `-p${part}`}@${domain}`;
}

/**
 * Inscription par Better Auth. Le corps d'une réponse réussie n'est jamais lu (jeton de session) ; sur un échec, seul le code d'erreur est cité.
 * @param {{ baseUrl: string, email: string, password: string, origin?: string }} options
 * @param {typeof fetch} fetchImpl
 */
export async function signUp({ baseUrl, email, password, origin }, fetchImpl) {
  /** @type {Record<string, string>} */
  const headers = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  let response;
  try {
    response = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/sign-up/email`, {
      method: "POST",
      headers,
      body: JSON.stringify({ email, password, name: "E2E" }),
    });
  } catch {
    // Erreur d'origine jamais citée (URL, hôte).
    throw new Error(
      "Inscription du compte e2e en échec : Neon Auth injoignable.",
    );
  }
  if (!response.ok) {
    const code = await errorCode(response);
    throw new Error(
      `Inscription du compte e2e en échec (HTTP ${response.status}${code ? `, code ${code}` : ""}) : domaine de confiance, Origin (--origin) ou e-mail refusé ?`,
    );
  }
}

/**
 * Code d'erreur Better Auth (ex. INVALID_EMAIL), seulement s'il a la forme d'un jeton MAJUSCULE_SOUS_TIRET :
 * rien d'autre du corps n'est jamais cité. Lu uniquement sur une réponse en échec (pas de jeton de session).
 * @param {Response} response
 * @returns {Promise<string | null>}
 */
async function errorCode(response) {
  try {
    const body = JSON.parse(await response.text());
    const code = body && typeof body === "object" ? body.code : undefined;
    return typeof code === "string" && /^[A-Z0-9_]{3,64}$/.test(code)
      ? code
      : null;
  } catch {
    return null;
  }
}

/**
 * @param {string} ownerUrl @param {string} email @param {typeof fetch} fetchImpl
 * @returns {Promise<string>}
 */
export async function findUserId(ownerUrl, email, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(`https://${new URL(ownerUrl).host}/sql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Neon-Connection-String": ownerUrl,
      },
      body: JSON.stringify({
        query: 'select id from neon_auth."user" where email = $1 limit 1',
        params: [email],
      }),
    });
  } catch {
    throw new Error(
      "Lecture de l'utilisateur e2e en échec : base injoignable.",
    );
  }
  if (!response.ok) {
    throw new Error(
      `Lecture de l'utilisateur e2e en échec (HTTP ${response.status}).`,
    );
  }
  /** @type {unknown} */
  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const rows = /** @type {{ rows?: unknown } | null} */ (payload)?.rows;
  const first = Array.isArray(rows) ? rows[0] : undefined;
  const id = Array.isArray(first)
    ? first[0]
    : /** @type {{ id?: unknown } | undefined} */ (first)?.id;
  if (typeof id !== "string" || !UUID.test(id)) {
    throw new Error(
      "Utilisateur e2e introuvable dans neon_auth.user (id refusé).",
    );
  }
  return id;
}

/** Ligne KEY=valeur pour $GITHUB_ENV ; refuse un retour à la ligne (injection). */
function line(/** @type {string} */ key, /** @type {string} */ value) {
  if (/[\r\n]/.test(key + value))
    throw new Error(`${key} : valeur multiligne refusée.`);
  return `${key}=${value}\n`;
}

/** @param {string[]} args @param {string} flag */
function option(args, flag) {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value?.startsWith("--")) throw new Error(`${flag} : valeur refusée.`);
  return value;
}

/**
 * @typedef {{ fetch: typeof fetch, log: (line: string) => void, randomPassword?: () => string }} Io
 * @param {string[]} argv @param {Record<string, string | undefined>} env @param {Io} io
 */
export async function run(argv, env, io) {
  if (!env.GITHUB_ACTIONS) {
    throw new Error(
      "e2e-account ne tourne que sous GitHub Actions (branche éphémère).",
    );
  }
  const ownerEnv = option(argv, "--owner-env");
  if (!ownerEnv) throw new Error("--owner-env attendu.");
  if (!ENV_NAME.test(ownerEnv)) throw new Error("Nom de variable refusé.");
  const origin = option(argv, "--origin");
  if (origin && !ORIGIN.test(origin)) throw new Error("--origin refusée.");
  const part = option(argv, "--part");
  if (part !== undefined && !PART.test(part))
    throw new Error("--part refusée.");
  const ownerUrl = env[ownerEnv];
  if (!ownerUrl) throw new Error(`${ownerEnv} manquante.`);
  const baseUrl = env.NEON_AUTH_BASE_URL;
  if (!baseUrl) throw new Error("NEON_AUTH_BASE_URL manquante.");
  if (!env.GITHUB_ENV) throw new Error("GITHUB_ENV manquante.");

  const email = buildEmail(
    env.GITHUB_RUN_ID ?? randomBytes(6).toString("hex"),
    option(argv, "--email-domain") ?? "example.test",
    env.GITHUB_RUN_ATTEMPT || "1",
    part,
  );
  const password = (
    io.randomPassword ?? (() => randomBytes(32).toString("hex"))
  )();

  // Masques d'abord : aucune valeur ne doit atteindre le journal avant eux.
  io.log(`::add-mask::${password}`);
  io.log(`::add-mask::${email}`);
  await signUp({ baseUrl, email, password, origin }, io.fetch);
  const userId = await findUserId(ownerUrl, email, io.fetch);
  io.log(`::add-mask::${userId}`);
  appendFileSync(
    env.GITHUB_ENV,
    line("E2E_USER_EMAIL", email) +
      line("E2E_USER_PASSWORD", password) +
      line("SEED_OWNER_USER_ID", userId),
  );
  io.log(
    "Compte e2e créé ; E2E_USER_EMAIL, E2E_USER_PASSWORD et SEED_OWNER_USER_ID écrites.",
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await run(process.argv.slice(2), process.env, {
      fetch: globalThis.fetch,
      log: (l) => console.log(l),
    });
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "e2e-account en échec.",
    );
    process.exitCode = 1;
  }
}
