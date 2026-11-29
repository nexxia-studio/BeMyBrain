// Mot de passe d'app_guest pour le job « Tests » de ci.yml (BRAIN-9, PR B, tâche 22).
// app_guest est créé SANS mot de passe par la migration 0013 : il n'existe qu'après `pnpm db:migrate:test`,
// donc après l'étape qui détient NEON_API_KEY (avant pnpm install, motif ADR-010). Ici, aucune clé d'API :
// ALTER ROLE avec l'URL propriétaire de la branche éphémère, déjà présente dans le job (la migration en
// a besoin). Mot de passe aléatoire, masqué (::add-mask::) avant toute requête et toute écriture, puis
// DATABASE_TEST_GUEST_URL écrite dans $GITHUB_ENV. Tourne après l'installation (pilote Neon) ; refuse
// de tourner hors GitHub Actions. Les previews passent par neon-branch.mjs --guest-env (ALTER ROLE en SQL sur HTTP : l'API Neon refuse reset_password pour un rôle sans mot de passe).
//
// Usage : node scripts/ci/guest-password.mjs --owner-env <VAR> --guest-env <VAR>
// Messages : jamais d'hôte, d'URL, de mot de passe ni d'erreur brute du pilote (elle porte le client).
import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { withRole } from "./neon-branch.mjs";

const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const HEX = /^[0-9a-f]{32,}$/;

/**
 * @typedef {{ query: (sql: string) => Promise<unknown>, log: (line: string) => void, randomPassword?: () => string }} Io
 * @param {{ ownerUrl: string, envName: string, githubEnv: string }} options
 * @param {Io} io
 */
export async function setGuestPassword({ ownerUrl, envName, githubEnv }, io) {
  if (!ENV_NAME.test(envName)) throw new Error("Nom de variable refusé.");
  const password = (
    io.randomPassword ?? (() => randomBytes(24).toString("hex"))
  )();
  // Hexadécimal seulement : ALTER ROLE n'accepte pas de paramètre, le littéral ne doit rien contenir d'autre.
  if (!HEX.test(password)) throw new Error("Mot de passe généré refusé.");
  const guestUrl = withRole(ownerUrl, "app_guest", password);

  // Masques d'abord : aucune valeur ne doit atteindre le journal avant eux (le script ne tourne que sous Actions).
  io.log(`::add-mask::${password}`);
  io.log(`::add-mask::${guestUrl}`);
  try {
    await io.query(`ALTER ROLE app_guest WITH PASSWORD '${password}'`);
  } catch {
    // Erreur d'origine jamais citée : le pilote y attache son client (hôte, mot de passe).
    throw new Error(
      "ALTER ROLE app_guest en échec : rôle absent (migration 0013 appliquée ?) ou connexion refusée.",
    );
  }
  appendFileSync(githubEnv, `${envName}=${guestUrl}\n`);
  io.log(`Mot de passe d'app_guest posé ; ${envName} écrite.`);
}

/** @param {string[]} args @param {string} flag */
function option(args, flag) {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

/**
 * @param {string[]} argv @param {Record<string, string | undefined>} env @param {Io} io
 */
export async function run(argv, env, io) {
  if (!env.GITHUB_ACTIONS) {
    throw new Error(
      "guest-password ne tourne que sous GitHub Actions (branche éphémère).",
    );
  }
  const ownerEnv = option(argv, "--owner-env");
  const guestEnv = option(argv, "--guest-env");
  if (!ownerEnv || !guestEnv)
    throw new Error("--owner-env et --guest-env attendus.");
  if (!ENV_NAME.test(ownerEnv)) throw new Error("Nom de variable refusé.");
  const ownerUrl = env[ownerEnv];
  if (!ownerUrl) throw new Error(`${ownerEnv} manquante.`);
  if (!env.GITHUB_ENV) throw new Error("GITHUB_ENV manquante.");
  await setGuestPassword(
    { ownerUrl, envName: guestEnv, githubEnv: env.GITHUB_ENV },
    io,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { Pool } = await import("@neondatabase/serverless");
  const pool = new Pool({
    connectionString: process.env[option(process.argv, "--owner-env") ?? ""],
  });
  // Écouteur permanent : une erreur de socket sans écouteur tue le processus avec son client (gotcha).
  pool.on("error", () => {});
  pool.on("connect", (client) => client.on("error", () => {}));
  try {
    await run(process.argv.slice(2), process.env, {
      query: (sql) => pool.query(sql),
      log: (l) => console.log(l),
    });
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "guest-password en échec.",
    );
    process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
}
