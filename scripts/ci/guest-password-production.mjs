// Mot de passe d'app_guest en production (workflow « Poser le mot de passe app_guest », workflow_dispatch,
// environnement `production`) : aucun geste manuel, rien n'est affiché ni écrit dans $GITHUB_ENV.
//   1. mot de passe aléatoire, masqué (::add-mask::) avant tout appel ;
//   2. ALTER ROLE app_guest WITH LOGIN PASSWORD (SQL sur HTTP en TLS, URL propriétaire ; Neon refuse un verrou déjà haché) ;
//   3. DATABASE_GUEST_URL = URL propriétaire avec le rôle app_guest (même hôte et base qu'app_backend),
//      posée dans Vercel, Production seulement, type sensitive (créée ou mise à jour).
// Le redéploiement est l'étape suivante du workflow (vercel-production-deploy.mjs).
// Rejouable : chaque passage change le mot de passe ; l'ancien déploiement ne se connecte plus à la page
// invitée jusqu'au redéploiement (la page d'erreur neutre s'affiche, le reste de l'app tourne).
// Variables lues (aucune autre) : DATABASE_URL, VERCEL_TOKEN, VERCEL_PROJECT_ID, VERCEL_TEAM_ID, GITHUB_ACTIONS.
// Sans dépendance, aucune installation dans le job.
import { pathToFileURL } from "node:url";

import { randomGuestPassword, setGuestRolePassword } from "./guest-role.mjs";
import { withRole } from "./neon-branch.mjs";
import { call } from "./vercel-preview-env.mjs";

export const GUEST_KEY = "DATABASE_GUEST_URL";

/** @param {string} name @param {string | undefined} value */
function required(name, value) {
  if (!value) throw new Error(`${name} manquante.`);
  return value;
}

/**
 * Crée ou met à jour la variable Production (sans branche git), type sensitive.
 * @param {import("./vercel-preview-env.mjs").Api} api @param {string} value
 */
export async function putGuestUrl(api, value) {
  const { envs = [] } = await call(
    api,
    "GET env",
    `/v10/projects/${api.projectId}/env`,
  );
  const existing =
    /** @type {{ id: string, key: string, target?: string[] | string, gitBranch?: string }[]} */ (
      envs
    ).filter(
      (e) =>
        e.key === GUEST_KEY &&
        !e.gitBranch &&
        [e.target].flat().includes("production"),
    );
  const desired = { value, type: "sensitive", target: ["production"] };
  if (existing.length > 0) {
    for (const variable of existing) {
      await call(
        api,
        "PATCH env",
        `/v9/projects/${api.projectId}/env/${variable.id}`,
        {},
        {
          method: "PATCH",
          body: JSON.stringify(desired),
        },
      );
    }
    return "mise à jour";
  }
  await call(
    api,
    "POST env",
    `/v10/projects/${api.projectId}/env`,
    {},
    {
      method: "POST",
      body: JSON.stringify({ key: GUEST_KEY, ...desired }),
    },
  );
  return "créée";
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ fetch: typeof fetch, log: (line: string) => void, sleep?: (ms: number) => Promise<void>, randomPassword?: () => string }} io
 */
export async function run(env, io) {
  if (!env.GITHUB_ACTIONS) {
    throw new Error(
      "guest-password-production ne tourne que sous GitHub Actions.",
    );
  }
  const ownerUrl = required("DATABASE_URL", env.DATABASE_URL);
  const api = {
    token: required("VERCEL_TOKEN", env.VERCEL_TOKEN),
    projectId: required("VERCEL_PROJECT_ID", env.VERCEL_PROJECT_ID),
    teamId: required("VERCEL_TEAM_ID", env.VERCEL_TEAM_ID),
    fetch: io.fetch,
    sleep: io.sleep,
  };
  const password = (io.randomPassword ?? randomGuestPassword)();
  const guestUrl = withRole(ownerUrl, "app_guest", password);

  // Masques d'abord : dépôt public, aucune valeur ne doit atteindre le journal avant eux.
  for (const value of new Set([
    password,
    guestUrl,
    api.projectId,
    api.teamId,
    new URL(ownerUrl).host,
  ])) {
    io.log(`::add-mask::${value}`);
  }

  await setGuestRolePassword({ fetch: io.fetch }, ownerUrl, password);
  io.log("Mot de passe d'app_guest posé en production.");
  const action = await putGuestUrl(api, guestUrl);
  io.log(
    `${GUEST_KEY} ${action} (Production, sensitive). Redéploiement à suivre.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  run(process.env, { fetch, log: (l) => console.log(l) }).catch(
    (/** @type {unknown} */ error) => {
      console.error(
        error instanceof Error
          ? error.message
          : "guest-password-production en échec.",
      );
      process.exitCode = 1;
    },
  );
}
