"use server";

import { refresh } from "next/cache";

import { requireSessionWithToken } from "@/lib/session";
import {
  BUCKET_ERROR_MESSAGES,
  type BucketErrorCode,
} from "@/modules/bucket/errors";

import { runWebAction } from "../../web-action";

/**
 * Issue des actions de l'écran Bucket List. `code` : seulement un code de `BucketError` (traduit par l'écran,
 * `bucket.errors.*`) ; toute autre panne → `{ ok: false }` sans code, message générique côté écran. Aucune
 * donnée dans le retour (la route est rafraîchie par `runWebAction` après une écriture réussie), jamais de
 * texte de la base ni d'erreur brute. Côté client : appeler par `settleAction` (`src/lib/settle-action.ts`).
 */
export type BucketActionResult =
  { ok: true } | { ok: false; code?: BucketErrorCode };

// Les écritures passent par le registre (ADR-009, `bucket.*`) via runWebAction (session, jeton, journal,
// rafraîchissement) ; le nom de l'action est fixé ici, l'origine est toujours `app`, le workspace vient de la
// session. Paramètres validés par le schéma strict du registre puis par le module.

function isBucketErrorCode(code: string): code is BucketErrorCode {
  return Object.hasOwn(BUCKET_ERROR_MESSAGES, code);
}

async function run(
  token: string,
  workspaceId: string,
  name: string,
  params: unknown,
): Promise<BucketActionResult> {
  const outcome = await runWebAction(token, workspaceId, "app", name, params);
  if (outcome.ok) return { ok: true };
  return outcome.code !== undefined && isBucketErrorCode(outcome.code)
    ? { ok: false, code: outcome.code }
    : { ok: false };
}

/** Ajoute un élément (`bucket.addItem`) : intitulé, catégorie et date AAAA-MM-JJ optionnelle. */
export async function addBucketItem(
  input: unknown,
): Promise<BucketActionResult> {
  const { session, token } = await requireSessionWithToken();
  return run(token, session.workspaceId, "bucket.addItem", input);
}

/** Modifie un élément (`bucket.updateItem`) ; `dueOn: null` efface la date. */
export async function updateBucketItem(
  itemId: string,
  patch: unknown,
): Promise<BucketActionResult> {
  const { session, token } = await requireSessionWithToken();
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
    return { ok: false, code: "invalid_params" };
  }
  const fields = patch;
  return run(token, session.workspaceId, "bucket.updateItem", {
    ...fields,
    itemId,
  });
}

/** Coche ou décoche (`bucket.markDone`), idempotent côté module. */
export async function markBucketDone(
  itemId: string,
  done: boolean,
): Promise<BucketActionResult> {
  const { session, token } = await requireSessionWithToken();
  return run(token, session.workspaceId, "bucket.markDone", { itemId, done });
}

/** Supprime un élément. Idempotent : un élément déjà supprimé (autre onglet) n'est pas une erreur. */
export async function removeBucketItem(
  itemId: string,
): Promise<BucketActionResult> {
  const { session, token } = await requireSessionWithToken();
  const out = await run(token, session.workspaceId, "bucket.removeItem", {
    itemId,
  });
  if (out.ok || out.code !== "item_not_found") return out;
  refresh();
  return { ok: true };
}
