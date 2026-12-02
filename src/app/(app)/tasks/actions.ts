"use server";

import { requireSessionWithToken } from "@/lib/session";

import {
  TASK_ERROR_MESSAGES,
  type TaskErrorCode,
} from "@/modules/tasks/errors";

import { runScreenAction } from "../screen-action";

/**
 * Issue renvoyée aux écrans de tâches. `code` : seulement un code traduit par `tasks.errors.*` (codes de
 * `TaskError`, y compris pour un client ou une catégorie désignés par nom) ; tout autre refus et toute panne
 * → `{ ok: false }` sans code, message générique côté écran. `archived` et `id` : nom de catégorie pris par
 * une archivée. Les codes de `ClientsError` sortent par les actions de `settings/clients/` (`ScreenErrorCode`).
 */
export type AppActionResult =
  | { ok: true; result: unknown }
  | { ok: false; code?: TaskErrorCode; archived?: boolean; id?: string };

function isTaskErrorCode(code: string): code is TaskErrorCode {
  return Object.hasOwn(TASK_ERROR_MESSAGES, code);
}

/**
 * Server Action des écrans de l'app (liste, détail, corbeille, ajout rapide) : toute écriture passe par
 * le registre (ADR-009), jamais par `mutations.ts`. Session d'abord ; origine toujours `app`, jamais lue
 * des arguments. Côté client : appeler par `settleAction`.
 */
// raccourci: toute action du canal web est appelable ici, comme par la palette (aucun gain de sécurité à filtrer `tasks.*`) — restreindre si un écran ne doit jamais déclencher une action d'un autre module.
export async function runAppAction(
  name: unknown,
  params: unknown,
): Promise<AppActionResult> {
  const { session, token } = await requireSessionWithToken();
  const outcome = await runScreenAction(
    token,
    session.workspaceId,
    name,
    params,
  );
  if (outcome.ok) return outcome;
  if (outcome.code === undefined || !isTaskErrorCode(outcome.code))
    return { ok: false };
  return { ...outcome, code: outcome.code };
}
