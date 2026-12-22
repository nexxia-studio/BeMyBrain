// Appelé seulement par les Server Actions de (app), après leur garde de session ; jamais côté client.
import "server-only";

import { captureException } from "@sentry/nextjs";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { deferAfterResponse } from "@/lib/defer-after-response";
import { DomainError } from "@/lib/errors";
import { syncLocaleCookie } from "@/lib/locale-cookie";
import { redirectIfRejectedToken } from "@/lib/session";
import { type ActionOutcome, runActionWithToken } from "@/modules/actions/run";
import type { WebActionOrigin } from "@/modules/actions/types";
import { localeSchema } from "@/modules/core/schemas";
import {
  channelBeforeWrite,
  signalAfterWrite,
} from "@/modules/shopping/write-signal";

/**
 * Issue d'une action du canal web. `code` : code stable d'un refus attendu (DomainError), traduit par
 * l'écran ; absent pour une panne. Jamais de texte de la base ni de valeur reçue.
 */
export type WebActionResult =
  | { ok: true; result: unknown }
  | { ok: false; code?: string; archived?: boolean; id?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Détail d'un « nom pris » : seulement `archived` (booléen) et l'`id` de l'archivé (uuid vérifié), jamais le
 * nom ni un autre champ de l'erreur.
 */
function nameTakenDetail(error: DomainError): {
  archived?: boolean;
  id?: string;
} {
  const { archived, id } = error as { archived?: unknown; id?: unknown };
  if (typeof archived !== "boolean") return {};
  return typeof id === "string" && UUID.test(id)
    ? { archived, id }
    : { archived };
}

/**
 * Effets propres au web d'une action réussie (cookies, rendu) : le registre est sans Next, ils vivent ici.
 * Changer de langue : NEXT_LOCALE recopié depuis la langue enregistrée (ADR-007). Toute écriture : route
 * rafraîchie (liste, détail, tuiles relus) ; une lecture ne touche pas au rendu.
 */
async function applyWebEffects(outcome: ActionOutcome): Promise<void> {
  if (outcome.name === "core.setLocale")
    await syncLocaleCookie(localeSchema.parse(outcome.result));
  if (outcome.access === "write") refresh();
}

// Forme d'un nom du registre (`module.action`) : seul ce qui y ressemble part en tag, jamais un texte libre.
const ACTION_NAME = /^[a-z]+\.[A-Za-z]+$/;

// Actions dont l'erreur brute ne doit jamais sortir : partage (paramètres SQL : hachage, chiffré du jeton) et
// listes d'envies (titres, liens et prix saisis ; une erreur brute du pilote porte son client, hôte et mot de passe).
// Clients et catégories de tâches : noms saisis (aucun nom dans les traces, spec todo-pro). tasks.create et
// tasks.update gardent l'erreur entière : seule une erreur qui ressemble à du SQL avec paramètres est réduite.
const REDUCED_ACTION =
  /^(?:shopping\.\w*Share\w*|wishlist\.\w+|bucket\.\w+|clients\.\w+|tasks\.\w*Categor\w+)$/;
// Message d'une erreur du pilote Drizzle : « Failed query: <SQL> params: <valeurs> ».
const SQL_WITH_PARAMS =
  /failed query|\b(?:select|insert|update|delete)\b[\s\S]*\bparams?\b/i;
const SQLSTATE = /^[0-9A-Z]{5}$/;

function safeActionName(name: unknown): string {
  return typeof name === "string" && ACTION_NAME.test(name) ? name : "invalid";
}

/** SQLSTATE (sur l'erreur ou sa cause) sinon nom de classe : jamais le message ni la cause bruts. */
function errorTag(error: unknown): string {
  const read = (e: unknown): unknown => (e as { code?: unknown } | null)?.code;
  for (const code of [read(error), read((error as { cause?: unknown })?.cause)])
    if (typeof code === "string" && SQLSTATE.test(code)) return code;
  const ctor = (error as { constructor?: { name?: unknown } } | null)
    ?.constructor?.name;
  return typeof ctor === "string" ? ctor : typeof error;
}

function mustBeReduced(error: unknown, action: string): boolean {
  if (REDUCED_ACTION.test(action)) return true;
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" && SQL_WITH_PARAMS.test(message);
}

/**
 * Ce qui part au journal et à Sentry. Action de partage ou erreur qui ressemble à une requête SQL avec
 * paramètres : erreur réduite (étiquette et nom d'action, sans `message` ni `cause`). Sinon l'erreur telle quelle.
 */
function loggable(error: unknown, name: unknown): unknown {
  const action = safeActionName(name);
  if (!mustBeReduced(error, action)) return error;
  return new Error(`action en échec : ${errorTag(error)} (${action})`);
}

function captureActionFailure(error: unknown, name: unknown): void {
  captureException(loggable(error, name), {
    tags: { action: safeActionName(name) },
  });
}

/**
 * Exécute une action du registre pour une Server Action déjà gardée (ADR-009). `token` et `workspaceId`
 * viennent de la session, `origin` est posée en dur par la Server Action appelante ; `name` et `params`
 * viennent du client et ne servent qu'à choisir et paramétrer l'action, jamais journalisés.
 * Refus attendu (DomainError : nom inconnu, paramètres invalides, contexte incomplet, refus métier d'un
 * module) → `{ ok: false, code }`, seul le code est journalisé.
 * Toute autre erreur (base, identité non appliquée…) est une panne : journalisée côté serveur
 * (`console.error`, l'erreur seule) et envoyée à Sentry, puis `{ ok: false }`.
 * Une fois l'action réussie, l'écriture est faite : un échec des effets web (cookie, rendu) est journalisé
 * et envoyé à Sentry mais n'annonce pas un échec trompeur.
 * Sentry ne reçoit que l'erreur et le nom de l'action en tag, le journal que l'erreur : ni paramètres, ni
 * session, ni jeton.
 */
export async function runWebAction(
  token: string,
  workspaceId: string,
  origin: WebActionOrigin,
  name: unknown,
  params: unknown,
): Promise<WebActionResult> {
  // Canal d'avant une rotation (révoquer, régénérer) : lu avant l'action, seul moment où l'ancien existe encore.
  const previousChannel = await channelBeforeWrite(name, token, workspaceId);
  let outcome: ActionOutcome;
  try {
    outcome = await runActionWithToken(
      token,
      workspaceId,
      origin,
      name,
      params,
    );
  } catch (error) {
    // Erreurs de contrôle de Next (redirect, notFound) : jamais avalées (docs/gotchas.md).
    unstable_rethrow(error);
    // Jeton expiré entre la garde et la base : renvoi vers /login, pas une panne (QA-1).
    await redirectIfRejectedToken(error);
    // Refus métier (registre ou module : ActionError, TaskError, CoreError…) : attendu, pas une panne.
    if (error instanceof DomainError) {
      console.warn("[actions] action refusée", { code: error.code });
      return { ok: false, code: error.code, ...nameTakenDetail(error) };
    }
    // Journal serveur gardé avec Sentry : inactif en local et en CI, quota ou panne possibles en production.
    console.error("[actions] action en échec", loggable(error, name));
    captureActionFailure(error, name);
    return { ok: false };
  }
  try {
    await applyWebEffects(outcome);
  } catch (error) {
    unstable_rethrow(error);
    console.error(
      "[actions] effets web en échec après l'action",
      loggable(error, outcome.name),
    );
    captureActionFailure(error, outcome.name);
  }
  // Après le commit (l'action est rendue) : jamais avant, un abonné relirait l'ancien état ; rien après un échec.
  if (outcome.access === "write")
    await deferAfterResponse(() =>
      signalAfterWrite(
        outcome.name,
        outcome.result,
        previousChannel,
        token,
        workspaceId,
      ),
    );
  return { ok: true, result: outcome.result };
}
