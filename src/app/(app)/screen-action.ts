// Appelé seulement par les Server Actions de (app), après leur garde de session ; jamais côté client.
import "server-only";

import {
  CLIENTS_ERROR_MESSAGES,
  type ClientsErrorCode,
} from "@/modules/clients/errors";
import {
  TASK_ERROR_MESSAGES,
  type TaskErrorCode,
} from "@/modules/tasks/errors";

import { runWebAction } from "./web-action";

/**
 * Issue renvoyée aux écrans. `code` : seulement un code de l'espace de traduction de l'écran (`C`) ; tout
 * autre refus et toute panne → `{ ok: false }` sans code. `archived` et `id` : « nom pris », `id`
 * seulement quand le nom appartient à un archivé. Jamais le nom ni le message de l'erreur.
 */
export type ScreenActionResult<C extends string> =
  | { ok: true; result: unknown }
  | { ok: false; code?: C; archived?: boolean; id?: string };

/**
 * Quatre codes existent dans les deux familles (`invalid_params`, `context_not_found`, `client_not_found`,
 * `client_context_mismatch`) avec des traductions différentes : chaque écran filtre sur SON espace
 * (`tasks.errors.*` ou `clients.errors.*`), jamais sur l'union.
 */
export function isTaskErrorCode(code: string): code is TaskErrorCode {
  return Object.hasOwn(TASK_ERROR_MESSAGES, code);
}

export function isClientsErrorCode(code: string): code is ClientsErrorCode {
  return Object.hasOwn(CLIENTS_ERROR_MESSAGES, code);
}

/** Lance une action du registre (origine `app`) et ne laisse sortir que les codes acceptés par `isCode`. */
export async function runScreenAction<C extends string>(
  token: string,
  workspaceId: string,
  name: unknown,
  params: unknown,
  isCode: (code: string) => code is C,
): Promise<ScreenActionResult<C>> {
  const outcome = await runWebAction(token, workspaceId, "app", name, params);
  if (outcome.ok) return outcome;
  if (outcome.code === undefined || !isCode(outcome.code)) return { ok: false };
  return {
    ok: false,
    code: outcome.code,
    ...(outcome.archived !== undefined && { archived: outcome.archived }),
    ...(outcome.id !== undefined && { id: outcome.id }),
  };
}
