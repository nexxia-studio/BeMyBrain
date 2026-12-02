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

/** Codes que les écrans savent traduire : `tasks.errors.*` et `clients.errors.*`. */
export type ScreenErrorCode = TaskErrorCode | ClientsErrorCode;

/**
 * Issue renvoyée aux écrans. `code` : seulement un code traduit par `tasks.errors.*` ou `clients.errors.*` ;
 * tout autre refus et toute panne → `{ ok: false }` sans code. `archived` et `id` : « nom pris », `id`
 * seulement quand le nom appartient à un archivé. Jamais le nom ni le message de l'erreur.
 */
export type ScreenActionResult =
  | { ok: true; result: unknown }
  | { ok: false; code?: ScreenErrorCode; archived?: boolean; id?: string };

function isScreenErrorCode(code: string): code is ScreenErrorCode {
  return (
    Object.hasOwn(TASK_ERROR_MESSAGES, code) ||
    Object.hasOwn(CLIENTS_ERROR_MESSAGES, code)
  );
}

/** Lance une action du registre (origine `app`) et ne laisse sortir que des codes d'écran. */
export async function runScreenAction(
  token: string,
  workspaceId: string,
  name: unknown,
  params: unknown,
): Promise<ScreenActionResult> {
  const outcome = await runWebAction(token, workspaceId, "app", name, params);
  if (outcome.ok) return outcome;
  if (outcome.code === undefined || !isScreenErrorCode(outcome.code))
    return { ok: false };
  return {
    ok: false,
    code: outcome.code,
    ...(outcome.archived !== undefined && { archived: outcome.archived }),
    ...(outcome.id !== undefined && { id: outcome.id }),
  };
}
