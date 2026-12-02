"use server";

import { requireSessionWithToken } from "@/lib/session";

import { runScreenAction, type ScreenActionResult } from "../../screen-action";

// Écritures de l'écran Réglages > Catégories de tâches : chacune appelle UNE action du registre (ADR-009),
// session d'abord, origine `app`. Issue : seulement un code d'erreur traduit et, pour « nom pris », `archived`
// et `id` ; jamais le nom. Côté client : appeler par `settleAction`.

export async function saveCategory(
  params: unknown,
): Promise<ScreenActionResult> {
  const { session, token } = await requireSessionWithToken();
  return runScreenAction(
    token,
    session.workspaceId,
    "tasks.saveCategory",
    params,
  );
}

export async function moveCategory(
  params: unknown,
): Promise<ScreenActionResult> {
  const { session, token } = await requireSessionWithToken();
  return runScreenAction(
    token,
    session.workspaceId,
    "tasks.moveCategory",
    params,
  );
}

export async function archiveCategory(
  params: unknown,
): Promise<ScreenActionResult> {
  const { session, token } = await requireSessionWithToken();
  return runScreenAction(
    token,
    session.workspaceId,
    "tasks.archiveCategory",
    params,
  );
}

export async function unarchiveCategory(
  params: unknown,
): Promise<ScreenActionResult> {
  const { session, token } = await requireSessionWithToken();
  return runScreenAction(
    token,
    session.workspaceId,
    "tasks.unarchiveCategory",
    params,
  );
}

export async function createStarterCategories(
  params: unknown,
): Promise<ScreenActionResult> {
  const { session, token } = await requireSessionWithToken();
  return runScreenAction(
    token,
    session.workspaceId,
    "tasks.createStarterCategories",
    params,
  );
}
