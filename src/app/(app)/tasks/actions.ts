"use server";

import { requireSessionWithToken } from "@/lib/session";

import type { TaskErrorCode } from "@/modules/tasks/errors";

import {
  isTaskErrorCode,
  runScreenAction,
  type ScreenActionResult,
} from "../screen-action";

/**
 * Issue renvoyée aux écrans de tâches. `code` : seulement un code traduit par `tasks.errors.*` (codes de
 * `TaskError`, y compris pour un client ou une catégorie désignés par nom) ; tout autre refus et toute panne
 * → `{ ok: false }` sans code, message générique côté écran. `archived` et `id` : nom de catégorie pris par
 * une archivée. Les codes de `ClientsError` sortent par les actions de `settings/clients/` (`clients.errors.*`).
 */
export type AppActionResult = ScreenActionResult<TaskErrorCode>;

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
  return runScreenAction(
    token,
    session.workspaceId,
    name,
    params,
    isTaskErrorCode,
  );
}
