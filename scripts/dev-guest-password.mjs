// Mot de passe d'app_guest sur la base de développement (`dev`), même mécanisme que la production
// (scripts/ci/guest-role.mjs) : ALTER ROLE en SQL sur HTTP, DATABASE_GUEST_URL écrite dans `.env`.
// Usage : pnpm dev:guest-password                 (base dev ; après `pnpm db:migrate`, le rôle vient de 0013)
//         pnpm dev:guest-password --target test   (branche test ; DATABASE_TEST_GUEST_URL, après `pnpm db:migrate:test`)
// Cible `test` : mêmes garde-fous (local seulement, production refusée, hôte vérifié avant toute écriture) ;
// DATABASE_TEST_URL ne doit viser ni la production ni dev, DATABASE_TEST_AUTHENTICATED_URL le même endpoint.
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

export const TEST_KEY = "DATABASE_TEST_GUEST_URL";

/**
 * Vérifie que l'URL propriétaire de `DATABASE_TEST_URL` vise la branche `test` seulement.
 * @param {Record<string, string | undefined>} env @returns {string} l'URL propriétaire
 */
export function assertTestTarget(env) {
  if (isTrustedPlatform(env)) {
    throw new Error("dev-guest-password ne tourne qu'en local.");
  }
  const owner = env.DATABASE_TEST_URL;
  if (!owner) throw new Error("DATABASE_TEST_URL manquante.");
  if (!env.NEON_PRODUCTION_HOST) {
    throw new Error(
      "NEON_PRODUCTION_HOST manquante : vérification de l'hôte impossible.",
    );
  }
  const host = hostOfUrl(owner, "DATABASE_TEST_URL");
  if (
    host === parseHostVariable(env.NEON_PRODUCTION_HOST, "NEON_PRODUCTION_HOST")
  ) {
    throw new Error("DATABASE_TEST_URL vise la production : refusé.");
  }
  const dev = env.DATABASE_URL;
  if (dev && hostOfUrl(dev, "DATABASE_URL") === host) {
    throw new Error(
      "DATABASE_TEST_URL vise la même branche que DATABASE_URL : refusé, seule test est visée.",
    );
  }
  const app = env.DATABASE_TEST_AUTHENTICATED_URL;
  if (!app || hostOfUrl(app, "DATABASE_TEST_AUTHENTICATED_URL") !== host) {
    throw new Error(
      "DATABASE_TEST_AUTHENTICATED_URL doit viser le même endpoint que DATABASE_TEST_URL.",
    );
  }
  return owner;
}

/** Remplace la ligne KEY=… du fichier .env, ou l'ajoute. @param {string} text @param {string} value @param {string} [key] */
export function withEnvLine(text, value, key = KEY) {
  if (/[\r\n]/.test(value)) throw new Error("Valeur multiligne refusée.");
  const line = `${key}=${value}`;
  const lines = text.split("\n");
  const index = lines.findIndex((l) => l.startsWith(`${key}=`));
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
export async function run(env, io, target = "dev") {
  if (target !== "dev" && target !== "test") {
    throw new Error(
      "Cible inconnue : seules « dev » et « test » sont admises.",
    );
  }
  const ownerUrl =
    target === "test" ? assertTestTarget(env) : assertDevTarget(env);
  const key = target === "test" ? TEST_KEY : KEY;
  const password = (io.randomPassword ?? randomGuestPassword)();
  // Lu avant toute modification : un .env illisible ne laisse pas un mot de passe changé sans URL.
  const text = io.readEnv();
  await setGuestRolePassword({ fetch: io.fetch }, ownerUrl, password);
  io.writeEnv(
    withEnvLine(text, withRole(ownerUrl, "app_guest", password), key),
  );
  io.log(
    `Mot de passe d'app_guest posé sur ${target} ; ${key} écrite dans .env.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const args = process.argv.slice(2);
    const flag = args.indexOf("--target");
    const target = flag === -1 ? "dev" : args[flag + 1];
    if (args.length !== (flag === -1 ? 0 : 2)) {
      throw new Error("Usage : dev:guest-password [--target test]");
    }
    process.loadEnvFile(".env");
    await run(
      process.env,
      {
        fetch,
        log: (l) => console.log(l),
        readEnv: () => readFileSync(".env", "utf8"),
        writeEnv: (t) => writeFileSync(".env", t),
      },
      target,
    );
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "dev-guest-password en échec.",
    );
    process.exitCode = 1;
  }
}
