"use server";

import { captureException } from "@sentry/nextjs";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import {
  redirectIfRejectedToken,
  requireSession,
  requireSessionWithToken,
} from "@/lib/session";
import {
  WishlistError,
  type WishlistErrorCode,
} from "@/modules/wishlist/errors";
import { fetchLinkPreview } from "@/modules/wishlist/link-preview";
import {
  attachImage,
  createItem,
  deleteItem,
  editItem,
  markItemPurchased,
} from "@/modules/wishlist/service";
import type { WishlistItem } from "@/modules/wishlist/queries";
import {
  type AddItemInput,
  parseAddInput,
  parseLink,
  parseUpdateInput,
  type UpdateItemInput,
} from "@/modules/wishlist/schemas";

import { checkImageUrl } from "@/modules/wishlist/image-url";

import { allowPreview } from "./preview-guard";

/**
 * Issue des actions de l'écran Wishlist. `code` : seulement un code de `WishlistError` (traduit par l'écran,
 * `wishlist.errors.*`) ; toute autre panne → `{ ok: false }` sans code, message générique côté écran. Jamais
 * de texte de la base, du réseau ni de l'erreur brute. Côté client : appeler par `settleAction`
 * (`src/lib/settle-action.ts`).
 */
export type WishlistActionResult =
  { ok: true; item?: WishlistItem } | { ok: false; code?: WishlistErrorCode };

/** Aperçu d'un lien pour le formulaire : titre et image éventuels ; `{ ok: false }` = pas d'aperçu (jamais bloquant). */
export type PreviewLinkResult =
  { ok: true; title: string | null; imageUrl: string | null } | { ok: false };

type Preview = { title: string | null; imageUrl: string | null };

// Les actions ne passent PAS par le registre (ADR-009) : l'aperçu est un appel réseau sortant, hors canal
// assistant (tâche 43). Le workspace vient de la session, les entrées passent par les parseurs du module
// (champs inconnus refusés : ni imageUrl, ni kind, ni workspaceId, ni purchasedAt).

const SQLSTATE = /^[0-9A-Z]{5}$/;

/** SQLSTATE sinon nom de classe : jamais le message ni la cause (le pilote y met hôte et paramètres). */
function errorTag(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && SQLSTATE.test(code)) return code;
  const name = (error as { constructor?: { name?: unknown } } | null)
    ?.constructor?.name;
  return typeof name === "string" ? name : typeof error;
}

/** Corps d'une action : refus du module → code ; toute autre panne → `{ ok: false }`, journal réduit à l'étiquette. */
async function guarded(
  action: string,
  body: () => Promise<WishlistActionResult>,
): Promise<WishlistActionResult> {
  try {
    const outcome = await body();
    if (outcome.ok) refresh();
    return outcome;
  } catch (error) {
    // Erreurs de contrôle de Next (redirect, notFound) : jamais avalées (docs/gotchas.md).
    unstable_rethrow(error);
    // Jeton expiré entre la garde et la base : renvoi vers /login, pas une panne.
    await redirectIfRejectedToken(error);
    if (error instanceof WishlistError) return { ok: false, code: error.code };
    const tag = `wishlist en échec : ${errorTag(error)} (${action})`;
    console.error("[wishlist]", tag);
    captureException(new Error(tag), {
      tags: { action: `wishlist.${action}` },
    });
    return { ok: false };
  }
}

/**
 * Aperçu d'un lien, jamais bloquant : limite de débit dépassée, lien refusé, réseau en échec ou délai de 4 s
 * dépassé → null. `fetchLinkPreview(url)` seul : jamais de `deps` (verrou architecture.test.ts). L'image est
 * revérifiée avant d'être rendue (https, hôte public).
 */
async function previewOf(
  userId: string,
  canonicalUrl: string,
): Promise<Preview | null> {
  if (!allowPreview(userId)) return null;
  try {
    const preview = await fetchLinkPreview(canonicalUrl);
    if (!preview.ok) return null;
    return { title: preview.title, imageUrl: checkImageUrl(preview.imageUrl) };
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

/**
 * Pose l'image d'un aperçu dans une transaction à part, après la création ou la modification : un échec
 * (ou `{ applied: false }`, lien changé pendant l'aperçu) ne touche jamais au souhait déjà écrit.
 */
async function applyImage(
  token: string,
  workspaceId: string,
  item: WishlistItem,
  imageUrl: string | null,
  forUrl: string,
): Promise<WishlistItem> {
  if (imageUrl === null) return item;
  try {
    const { applied } = await attachImage(
      token,
      workspaceId,
      item.id,
      imageUrl,
      forUrl,
    );
    return applied ? { ...item, imageUrl } : item;
  } catch (error) {
    unstable_rethrow(error);
    console.error("[wishlist]", `image non posée : ${errorTag(error)}`);
    return item;
  }
}

/** Entrée de l'écran → entrée du module : espaces retirés autour du prix (le module les refuse). */
function withTrimmedPrice(input: unknown, keepEmptyPrice = false): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return input;
  }
  const record = { ...(input as Record<string, unknown>) };
  if (typeof record.price === "string") {
    record.price = record.price.trim();
    // Prix vide : absent (champ laissé vide du formulaire). La modification le remet à null (efface) plus bas.
    if (record.price === "" && !keepEmptyPrice) delete record.price;
  }
  return record;
}

/**
 * Aperçu d'un lien collé dans le formulaire. Lecture seule : n'écrit rien. Limite de débit par utilisateur
 * (PREVIEW_LIMIT par minute) ; au-delà, ou pour tout échec, `{ ok: false }` et le formulaire reste utilisable.
 */
export async function previewLink(url: string): Promise<PreviewLinkResult> {
  const session = await requireSession();
  try {
    const canonical = parseLink(url);
    const preview = await previewOf(session.userId, canonical);
    return preview ? { ok: true, ...preview } : { ok: false };
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false };
  }
}

/**
 * Ajoute un souhait. Ordre : validation, aperçu du lien (hors transaction, 4 s au plus), puis création en une
 * transaction courte, puis image dans une seconde transaction. Aucune transaction ouverte pendant l'appel réseau ;
 * l'échec de l'aperçu ou de l'image crée le souhait sans image. Le titre n'est pré-rempli par l'aperçu que si le
 * champ est vide ; sans titre ni aperçu de titre, refus normal (invalid_params), aucun souhait vide.
 */
export async function addWishlistItem(
  input: unknown,
): Promise<WishlistActionResult> {
  const { session, token } = await requireSessionWithToken();
  return guarded("addItem", async () => {
    const raw = withTrimmedPrice(input) as Record<string, unknown>;
    // Une entrée qui n'est pas un objet est refusée par parseAddInput (invalid_params) ; ici, lecture sûre.
    const rec = typeof raw === "object" && raw !== null ? raw : {};
    const hasLink = rec.url !== undefined && rec.url !== null;
    const emptyTitle =
      hasLink && typeof rec.title === "string" && rec.title.trim() === "";
    // Validation complète avant tout réseau ; un titre vide est remplacé par un témoin le temps de valider le reste.
    const parsed = parseAddInput(emptyTitle ? { ...raw, title: "x" } : raw);

    const preview = parsed.url
      ? await previewOf(session.userId, parsed.url)
      : null;

    // Titre d'aperçu : gardé seulement s'il est valide ; sinon le titre reste vide et le module refuse.
    let title = rec.title;
    if (emptyTitle) title = preview?.title ?? "";
    const item = await createItem(token, session.workspaceId, {
      ...raw,
      title,
    } as AddItemInput);
    if (!parsed.url) return { ok: true, item };
    return {
      ok: true,
      item: await applyImage(
        token,
        session.workspaceId,
        item,
        preview?.imageUrl ?? null,
        parsed.url,
      ),
    };
  });
}

/**
 * Modifie un souhait. L'écriture d'abord (transaction courte, qui relit le lien d'avant), puis, seulement si le
 * lien a CHANGÉ (updateItem efface alors l'image), l'aperçu du nouveau lien et sa pose (forUrl). Lien inchangé ou
 * retiré : aucun aperçu. Un prix vide (après retrait des espaces) efface le prix.
 */
export async function updateWishlistItem(
  itemId: string,
  patch: unknown,
): Promise<WishlistActionResult> {
  const { session, token } = await requireSessionWithToken();
  return guarded("updateItem", async () => {
    const raw = withTrimmedPrice(patch, true);
    if (
      typeof raw === "object" &&
      raw !== null &&
      (raw as Record<string, unknown>).price === ""
    ) {
      (raw as Record<string, unknown>).price = null;
    }
    parseUpdateInput(raw);
    const { before, item } = await editItem(
      token,
      session.workspaceId,
      itemId,
      raw as UpdateItemInput,
    );
    if (item.url === null || item.url === before?.url)
      return { ok: true, item };
    const preview = await previewOf(session.userId, item.url);
    return {
      ok: true,
      item: await applyImage(
        token,
        session.workspaceId,
        item,
        preview?.imageUrl ?? null,
        item.url,
      ),
    };
  });
}

/** Marque acheté ou non (idempotent : `purchased_at` d'un souhait déjà acheté est conservé). */
export async function markPurchased(
  itemId: string,
  purchased: boolean,
): Promise<WishlistActionResult> {
  const { session, token } = await requireSessionWithToken();
  return guarded("markPurchased", async () => ({
    ok: true,
    item: await markItemPurchased(
      token,
      session.workspaceId,
      itemId,
      purchased,
    ),
  }));
}

/** Supprime un souhait. Idempotent : un souhait déjà supprimé (autre onglet) n'est pas une erreur. */
export async function removeWishlistItem(
  itemId: string,
): Promise<WishlistActionResult> {
  const { session, token } = await requireSessionWithToken();
  return guarded("removeItem", async () => {
    try {
      await deleteItem(token, session.workspaceId, itemId);
    } catch (error) {
      unstable_rethrow(error);
      if (!(error instanceof WishlistError && error.code === "item_not_found"))
        throw error;
    }
    return { ok: true };
  });
}
