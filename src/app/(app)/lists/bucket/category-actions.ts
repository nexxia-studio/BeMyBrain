"use server";

import { requireSessionWithToken } from "@/lib/session";
import {
  CATEGORIES_ERROR_MESSAGES,
  type CategoriesErrorCode,
} from "@/modules/categories/errors";

import { runWebAction } from "../../web-action";

/**
 * Issue des actions de catégories de la Bucket List. `code` : seulement un code de `CategoriesError` (traduit par
 * le gestionnaire, `categories.errors.*`) ; toute autre panne → `{ ok: false }` sans code. Jamais de donnée, de
 * texte de la base ni d'erreur brute dans le retour. Côté client : appeler par `settleAction`. La route est
 * rafraîchie par `runWebAction` après une écriture réussie (le sélecteur du formulaire suit).
 */
export type CategoryActionResult =
  { ok: true } | { ok: false; code?: CategoriesErrorCode };

// Actions du registre `bucket.saveCategory` / `bucket.removeCategory` (canal web ; le `kind` est fixé par
// l'action du registre, jamais lu d'ici). Paramètres validés par le schéma strict du registre.

function isCategoriesErrorCode(code: string): code is CategoriesErrorCode {
  return Object.hasOwn(CATEGORIES_ERROR_MESSAGES, code);
}

async function run(
  token: string,
  workspaceId: string,
  name: string,
  params: unknown,
): Promise<CategoryActionResult> {
  const outcome = await runWebAction(token, workspaceId, "app", name, params);
  if (outcome.ok) return { ok: true };
  return outcome.code !== undefined && isCategoriesErrorCode(outcome.code)
    ? { ok: false, code: outcome.code }
    : { ok: false };
}

/** Crée (sans `id`) ou renomme une catégorie de la Bucket List ; renommer une catégorie de base fige son texte. */
export async function saveBucketCategory(input: {
  id?: string;
  name: string;
}): Promise<CategoryActionResult> {
  const { session, token } = await requireSessionWithToken();
  return run(token, session.workspaceId, "bucket.saveCategory", input);
}

/** Supprime une catégorie de la Bucket List : ses éléments passent en « Autre ». « Autre » est refusée. */
export async function removeBucketCategory(
  categoryId: string,
): Promise<CategoryActionResult> {
  const { session, token } = await requireSessionWithToken();
  return run(token, session.workspaceId, "bucket.removeCategory", {
    categoryId,
  });
}
