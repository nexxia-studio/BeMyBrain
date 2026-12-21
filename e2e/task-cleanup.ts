import type { Page } from "@playwright/test";
import { and, eq, isNull, sql } from "drizzle-orm";
import { createRemoteJWKSet } from "jose";

import {
  hostOfUrl,
  isTrustedPlatform,
  parseHostVariable,
} from "../scripts/neon-host.mjs";
import { DatabaseError, sqlStateOf } from "../src/db/database-error";
import { createPool } from "../src/db/pool";
import { tasks } from "../src/db/schema/tasks";
import { createPooledDb } from "../src/db/transaction-retry";
import {
  createTokenVerifier,
  createWithUserDb,
  type UserTx,
  type VerifyToken,
} from "../src/db/user-db";
import { parseAppEnv, type AppEnv } from "../src/env";
import { DomainError } from "../src/lib/errors";
import { getWorkspaceForUser } from "../src/modules/core/queries";
import { TaskError } from "../src/modules/tasks/errors";
import { moveTaskToTrash } from "../src/modules/tasks/mutations";

// Ménage des e2e de la to-do directement en base (BRAIN-125), pour le seul compte e2e : une connexion, une
// transaction, mêmes rôle, jeton et RLS que l'app. Sans import d'exécution de Playwright : testé par Vitest
// (tests/e2e/). Aucun message d'ici ne porte d'hôte, d'URL, de jeton, d'e-mail ni d'erreur brute du pilote :
// les journaux de CI sont publics.

// Endpoint de la production, écrit en dur parce que NEON_PRODUCTION_HOST n'existe pas en CI. Début de nom
// seulement, pas un hôte.
const PRODUCTION_ENDPOINT = "ep-autumn-cloud";
// Seuls paramètres des URL Neon. Le pilote laisse les autres remplacer ou ajouter des réglages de connexion
// (?user=, ?options=…).
const URL_PARAMS = new Set(["sslmode", "channel_binding"]);
const AUTH_COOKIE_PREFIX = "__Secure-neon-auth";
const TOKEN_TIMEOUT_MS = 10_000;
// Une transaction de l'app restée en vol peut tenir le verrou d'ordre ou une ligne : sans borne, le ménage
// attendrait jusqu'au délai de la fixture, sans liste des restes. Après un premier échec, attente raccourcie :
// le verrou d'ordre est commun au workspace, chaque tâche du lot l'attendrait à son tour.
const LOCK_TIMEOUT_MS = 5_000;
const LOCK_TIMEOUT_AFTER_FAILURE_MS = 100;
const LOCK_NOT_AVAILABLE = "55P03";

type Source = Record<string, string | undefined>;

/** Réglage local à la transaction. Hors point de sauvegarde : un ROLLBACK TO l'effacerait. */
const setLockTimeout = (ms: number, tx: UserTx) =>
  tx.execute(sql`select set_config('lock_timeout', ${String(ms)}, true)`);

const endpointOf = (host: string) => host.split(".")[0];

/**
 * Variables de l'app, refusées avant toute connexion si elles visent la production ou un autre rôle
 * qu'app_backend. Sans exception pour la CI ni pour NODE_ENV=production, contrairement à l'app : ici on écrit.
 */
export function cleanupEnv(source: Source): AppEnv {
  const env = parseAppEnv(source);
  const name = "DATABASE_AUTHENTICATED_URL";
  const url = new URL(env[name]);
  // new URL ne décode pas l'hôte d'une URL postgresql:, le pilote si : un hôte encodé passerait les
  // comparaisons ci-dessous et viserait quand même sa cible.
  if (!/^[a-z0-9.-]+$/i.test(url.hostname)) {
    throw new Error(`Ménage refusé : l'hôte de ${name} est illisible.`);
  }
  const endpoint = endpointOf(hostOfUrl(env[name], name));
  if (endpoint.startsWith(PRODUCTION_ENDPOINT)) {
    throw new Error(`Ménage refusé : ${name} vise la production.`);
  }
  const production = source.NEON_PRODUCTION_HOST;
  // Même exigence qu'assertNotProductionTarget ; la CI ne la définit pas.
  if (!production && !isTrustedPlatform(source)) {
    throw new Error("Ménage refusé : NEON_PRODUCTION_HOST manquante en local.");
  }
  if (
    production &&
    endpoint ===
      endpointOf(parseHostVariable(production, "NEON_PRODUCTION_HOST"))
  ) {
    throw new Error(`Ménage refusé : ${name} vise NEON_PRODUCTION_HOST.`);
  }
  // DATABASE_URL (propriétaire, sans RLS) est visible du processus Playwright en CI.
  if (
    url.username !== "app_backend" ||
    [...url.searchParams.keys()].some((key) => !URL_PARAMS.has(key))
  ) {
    throw new Error(
      `Ménage refusé : ${name} doit utiliser le rôle app_backend, avec les seuls paramètres ${[...URL_PARAMS].join(" et ")}.`,
    );
  }
  return env;
}

/** JWT de la session ouverte dans le navigateur de test, demandé à Neon Auth comme le fait l'app. */
export async function sessionToken(
  page: Page,
  authBaseUrl: string,
): Promise<string> {
  const cookie = (await page.context().cookies())
    .filter(({ name }) => name.startsWith(AUTH_COOKIE_PREFIX))
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
  if (!cookie) {
    throw new Error("Ménage impossible : aucune session dans le navigateur.");
  }
  let status: number | undefined;
  try {
    const response = await fetch(`${authBaseUrl.replace(/\/$/, "")}/token`, {
      headers: { Cookie: cookie },
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
    status = response.status;
    if (response.ok) {
      const { token } = (await response.json()) as { token?: unknown };
      if (typeof token === "string" && token !== "") return token;
    }
  } catch {
    // Ni cause ni corps : l'erreur réseau cite l'adresse, celle du JSON cite la réponse.
  }
  throw new Error(
    `Jeton refusé ou illisible (statut HTTP ${status ?? "aucun"}).`,
  );
}

/** Le jeton vérifié doit être celui du compte e2e : le ménage ne touche aucun autre compte. */
export function requireE2eAccount(
  verify: VerifyToken,
  expectedEmail: string | undefined,
): VerifyToken {
  return async (token) => {
    const claims = await verify(token);
    const { email } = claims;
    if (
      !expectedEmail ||
      typeof email !== "string" ||
      email.toLowerCase() !== expectedEmail.toLowerCase()
    ) {
      throw new Error(
        "Ménage refusé : la session n'est pas celle du compte E2E_USER_EMAIL.",
      );
    }
    return claims;
  };
}

/** Exécute `fn` dans une transaction du compte e2e, sur son workspace, puis ferme la connexion. */
export async function withE2eAccount<T>(
  page: Page,
  fn: (tx: UserTx, workspaceId: string) => Promise<T>,
): Promise<T> {
  const env = cleanupEnv(process.env);
  const token = await sessionToken(page, env.NEON_AUTH_BASE_URL);
  const pool = createPool(env.DATABASE_AUTHENTICATED_URL, "app_backend");
  try {
    const withUserDb = createWithUserDb({
      verify: requireE2eAccount(
        createTokenVerifier(
          createRemoteJWKSet(new URL(env.NEON_AUTH_JWKS_URL)),
          {
            issuer: env.NEON_AUTH_ISSUER,
            audience: env.NEON_AUTH_AUDIENCE,
          },
        ),
        process.env.E2E_USER_EMAIL,
      ),
      db: createPooledDb(pool),
      evictIdle: pool.evictIdle,
      poolName: "app_backend",
    });
    // Marqueur plutôt qu'une erreur : withUserDb masquerait son message.
    const noWorkspace = Symbol();
    const result = await withUserDb(token, async (tx, { userId }) => {
      // Même choix de workspace que l'app (session) : rien de nouveau sur « un utilisateur, un workspace ».
      const workspace = await getWorkspaceForUser(userId, tx);
      return workspace ? fn(tx, workspace.id) : noWorkspace;
    });
    if (result === noWorkspace) throw new Error("Compte e2e sans workspace.");
    return result;
  } finally {
    await pool.end();
  }
}

/**
 * Met chaque tâche à la corbeille, sous-tâches comprises (moveTaskToTrash). Inconnue ou déjà partie : ignorée.
 * Un point de sauvegarde par tâche : une erreur SQL n'emporte ni les précédentes ni les suivantes. `cause` est
 * la première erreur, sans message du pilote.
 */
export async function trashAll(
  workspaceId: string,
  ids: readonly string[],
  tx: UserTx,
): Promise<{ failed: string[]; cause?: Error }> {
  const failed: string[] = [];
  let cause: Error | undefined;
  await setLockTimeout(LOCK_TIMEOUT_MS, tx);
  for (const id of new Set(ids)) {
    try {
      await tx.transaction((savepoint) =>
        moveTaskToTrash(workspaceId, id, savepoint),
      );
    } catch (error) {
      if (error instanceof TaskError && error.code === "not_found") continue;
      cause ??=
        error instanceof DomainError
          ? error
          : new DatabaseError(sqlStateOf(error));
      failed.push(id);
      if (sqlStateOf(error) === LOCK_NOT_AVAILABLE) {
        await setLockTimeout(LOCK_TIMEOUT_AFTER_FAILURE_MS, tx);
      }
    }
  }
  return { failed, ...(cause && { cause }) };
}

/**
 * Tâches actives, des deux côtés, tous statuts, sous-tâches comprises, dont le titre commence par
 * « `prefix` » suivi d'une espace et contient `contains` après. Du texte, jamais un motif (ni LIKE ni regex).
 */
export async function findActiveTasks(
  workspaceId: string,
  { prefix, contains }: { prefix: string; contains: string },
  tx: UserTx,
): Promise<string[]> {
  const lead = `${prefix} `;
  const rows = await tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, workspaceId),
        isNull(tasks.deletedAt),
        sql`starts_with(${tasks.title}, ${lead}::text)`,
        sql`strpos(substr(${tasks.title}, length(${lead}::text) + 1), ${contains}::text) > 0`,
      ),
    );
  return rows.map((row) => row.id);
}
