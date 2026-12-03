"use server";

import { requireSessionWithToken } from "@/lib/session";

import type { ClientsErrorCode } from "@/modules/clients/errors";

import {
  isClientsErrorCode,
  runScreenAction,
  type ScreenActionResult,
} from "../../screen-action";

// Écritures de l'écran Réglages > Clients : chacune appelle UNE action du registre (ADR-009), session d'abord,
// origine `app`. Les paramètres viennent du client et sont validés par le schéma du registre.
// Issue : seulement un code d'erreur traduit et, pour « nom pris », `archived` et `id` ; jamais le nom.
// Côté client : appeler par `settleAction`.

export async function createClient(
  params: unknown,
): Promise<ScreenActionResult<ClientsErrorCode>> {
  const { session, token } = await requireSessionWithToken();
  return runScreenAction(
    token,
    session.workspaceId,
    "clients.create",
    params,
    isClientsErrorCode,
  );
}

export async function updateClient(
  params: unknown,
): Promise<ScreenActionResult<ClientsErrorCode>> {
  const { session, token } = await requireSessionWithToken();
  return runScreenAction(
    token,
    session.workspaceId,
    "clients.update",
    params,
    isClientsErrorCode,
  );
}

export async function archiveClient(
  params: unknown,
): Promise<ScreenActionResult<ClientsErrorCode>> {
  const { session, token } = await requireSessionWithToken();
  return runScreenAction(
    token,
    session.workspaceId,
    "clients.archive",
    params,
    isClientsErrorCode,
  );
}

export async function unarchiveClient(
  params: unknown,
): Promise<ScreenActionResult<ClientsErrorCode>> {
  const { session, token } = await requireSessionWithToken();
  return runScreenAction(
    token,
    session.workspaceId,
    "clients.unarchive",
    params,
    isClientsErrorCode,
  );
}
