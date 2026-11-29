// Mot de passe d'app_guest sur la base de développement (`dev`), même mécanisme que la production
// (scripts/ci/guest-role.mjs) : ALTER ROLE en SQL sur HTTP, DATABASE_GUEST_URL écrite dans `.env`.
// Usage : pnpm dev:guest-password   (après `pnpm db:migrate` : le rôle vient de la migration 0013)
// Rien n'est affiché : ni mot de passe, ni URL, ni hôte. Rejouable (chaque passage change le mot de passe).
// Garde-fous, tous bloquants : refuse sous GitHub Actions et Vercel ; NEON_PRODUCTION_HOST obligatoire et
// jamais l'hôte visé ; la branche `test` (DATABASE_TEST_URL) refusée ; DATABASE_AUTHENTICATED_URL doit viser
// le même endpoint que DATABASE_URL (la base de développement de l'app).
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { randomGuestPassword, setGuestRolePassword } from "./ci/guest-role.mjs";
import { withRole } from "./ci/neon-branch.mjs";
import {
  hostOfUrl,
  isTrustedPlatform,
  parseHostVariable,
} from "./neon-host.mjs";

export const KEY = "DATABASE_GUEST_URL";

/**
 * Vérifie que l'URL propriétaire vise `dev` seulement. @param {Record<string, string | undefined>} env
 * @returns {string} l'URL propriétaire
 */
export function assertDevTarget(env) {
  if (isTrustedPlatform(env)) {
    throw new Error("dev-guest-password ne tourne qu'en local.");
  }
  const owner = env.DATABASE_URL;
  if (!owner) throw new Error("DATABASE_URL manquante.");
  if (!env.NEON_PRODUCTION_HOST) {
    throw new Error(
      "NEON_PRODUCTION_HOST manquante : vérification de l'hôte impossible.",
    );
  }
  const host = hostOfUrl(owner, "DATABASE_URL");
  if (
    host === parseHostVariable(env.NEON_PRODUCTION_HOST, "NEON_PRODUCTION_HOST")
  ) {
    throw new Error("DATABASE_URL vise la production : refusé.");
  }
  for (const name of ["DATABASE_TEST_URL", "DATABASE_TEST_AUTHENTICATED_URL"]) {
    const other = env[name];
    if (other && hostOfUrl(other, name) === host) {
      throw new Error(
        `DATABASE_URL vise la même branche que ${name} : refusé, seule dev est visée.`,
      );
    }
  }
  const app = env.DATABASE_AUTHENTICATED_URL;
  if (!app || hostOfUrl(app, "DATABASE_AUTHENTICATED_URL") !== host) {
    throw new Error(
      "DATABASE_AUTHENTICATED_URL doit viser le même endpoint que DATABASE_URL.",
    );
  }
  return owner;
}

/** Remplace la ligne KEY=… du fichier .env, ou l'ajoute. @param {string} text @param {string} value */
export function withEnvLine(text, value) {
  if (/[\r\n]/.test(value)) throw new Error("Valeur multiligne refusée.");
  const line = `${KEY}=${value}`;
  const lines = text.split("\n");
  const index = lines.findIndex((l) => l.startsWith(`${KEY}=`));
  if (index >= 0) lines[index] = line;
  else {
    if (lines.at(-1) === "") lines.pop();
    lines.push(line, "");
  }
  return lines.join("\n");
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ fetch: typeof fetch, log: (line: string) => void, readEnv: () => string, writeEnv: (text: string) => void, randomPassword?: () => string }} io
 */
export async function run(env, io) {
  const ownerUrl = assertDevTarget(env);
  const password = (io.randomPassword ?? randomGuestPassword)();
  // Lu avant toute modification : un .env illisible ne laisse pas un mot de passe changé sans URL.
  const text = io.readEnv();
  await setGuestRolePassword({ fetch: io.fetch }, ownerUrl, password);
  io.writeEnv(withEnvLine(text, withRole(ownerUrl, "app_guest", password)));
  io.log(`Mot de passe d'app_guest posé sur dev ; ${KEY} écrite dans .env.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.loadEnvFile(".env");
    await run(process.env, {
      fetch,
      log: (l) => console.log(l),
      readEnv: () => readFileSync(".env", "utf8"),
      writeEnv: (t) => writeFileSync(".env", t),
    });
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "dev-guest-password en échec.",
    );
    process.exitCode = 1;
  }
}
