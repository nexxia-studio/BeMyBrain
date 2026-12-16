"use server";

import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { requireSession, requireSessionWithToken } from "@/lib/session";
import {
  WISHLIST_ERROR_MESSAGES,
  WishlistError,
  type WishlistErrorCode,
} from "@/modules/wishlist/errors";
import { centsToEuros } from "@/modules/wishlist/cents-to-euros";
import { classifyWishlistCategory } from "@/modules/wishlist/classify";
import type { WishlistCategoryKey } from "@/modules/wishlist/classify";
import { checkImageUrl } from "@/modules/wishlist/image-url";
import { fetchLinkPreview } from "@/modules/wishlist/link-preview";
import type { WishlistItem } from "@/modules/wishlist/queries";
import {
  parseAddInput,
  parseLink,
  parseUpdateInput,
  PRICE_MAX_CENTS,
} from "@/modules/wishlist/schemas";
import { attachImage } from "@/modules/wishlist/service";
import { siteTitle } from "@/modules/wishlist/site-title";

import { runWebAction } from "../../web-action";

import { allowPreview } from "./preview-guard";

/**
 * Issue des actions de l'écran Wishlist. `code` : seulement un code de `WishlistError` (traduit par l'écran,
 * `wishlist.errors.*`) ; toute autre panne → `{ ok: false }` sans code, message générique côté écran. Jamais
 * de texte de la base, du réseau ni de l'erreur brute. Côté client : appeler par `settleAction`
 * (`src/lib/settle-action.ts`).
 */
export type WishlistActionResult =
  { ok: true; item?: WishlistItem } | { ok: false; code?: WishlistErrorCode };

/**
 * Aperçu d'un lien pour le formulaire : titre, image, prix (centimes), marque éventuels et catégorie proposée
 * (toujours rendue, `other` par défaut) ; `{ ok: false }` = pas d'aperçu (jamais bloquant).
 */
export type PreviewLinkResult =
  | {
      ok: true;
      title: string | null;
      imageUrl: string | null;
      priceCents: number | null;
      brand: string | null;
      categoryKey: WishlistCategoryKey;
    }
  | { ok: false };

type Preview = {
  title: string | null;
  imageUrl: string | null;
  priceCents: number | null;
  brand: string | null;
  categoryKey: WishlistCategoryKey;
};

// Les écritures passent par le registre (ADR-009, `wishlist.*`) comme celles des Courses, via runWebAction
// (session, jeton, journal, rafraîchissement) ; le nom de l'action est fixé ici, l'origine est toujours `app`,
// le workspace vient de la session. `previewLink` reste une Server Action directe : appel réseau sortant,
// limite de débit par utilisateur, jamais au registre ni au canal assistant. La pose de l'image (`attachImage`,
// service.ts) suit l'aperçu dans une transaction à part : jamais depuis le registre.

function isWishlistErrorCode(code: string): code is WishlistErrorCode {
  return Object.hasOwn(WISHLIST_ERROR_MESSAGES, code);
}

type Run =
  { ok: true; result: unknown } | { ok: false; code?: WishlistErrorCode };

/** Action du registre, canal web : un refus du module garde son code, toute autre issue d'échec est générique. */
async function run(
  token: string,
  workspaceId: string,
  name: string,
  params: unknown,
): Promise<Run> {
  const outcome = await runWebAction(token, workspaceId, "app", name, params);
  if (outcome.ok) return outcome;
  return outcome.code !== undefined && isWishlistErrorCode(outcome.code)
    ? { ok: false, code: outcome.code }
    : { ok: false };
}

/** Refus de validation avant tout réseau : code du module ; erreur de contrôle de Next relancée. */
function refused(error: unknown): { ok: false; code?: WishlistErrorCode } {
  unstable_rethrow(error);
  return error instanceof WishlistError
    ? { ok: false, code: error.code }
    : { ok: false };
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
  if (!allowPreview(userId)) {
    console.warn("[wishlist]", "aperçu en échec : rate_limited");
    return null;
  }
  try {
    const preview = await fetchLinkPreview(canonicalUrl);
    // Journal : codes fixes seulement (PreviewFailure, ImageIssue), jamais l'URL, l'hôte ni le contenu de la
    // page (règle Sentry) ; de quoi distinguer, en production, un site qui bloque d'une page sans image.
    if (!preview.ok) {
      const { status } = preview;
      const code =
        typeof status === "number" &&
        Number.isInteger(status) &&
        status >= 100 &&
        status <= 599
          ? `${preview.reason} ${status}`
          : preview.reason;
      console.warn("[wishlist]", `aperçu en échec : ${code}`);
      return null;
    }
    if (preview.imageUrl === null)
      console.warn(
        "[wishlist]",
        `aperçu sans image : ${preview.imageIssue ?? "absent"}`,
      );
    const title = preview.title ?? null;
    const brand = preview.brand ?? null;
    return {
      title,
      imageUrl: checkImageUrl(preview.imageUrl),
      priceCents: preview.priceCents ?? null,
      brand,
      categoryKey: classifyWishlistCategory({
        category: preview.categoryHint ?? null,
        title,
        brand,
      }).key,
    };
  } catch (error) {
    unstable_rethrow(error);
    console.warn("[wishlist]", "aperçu en échec : exception");
    return null;
  }
}

const SQLSTATE = /^[0-9A-Z]{5}$/;

/** SQLSTATE sinon nom de classe : jamais le message ni la cause (le pilote y met hôte et paramètres). */
function errorTag(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && SQLSTATE.test(code)) return code;
  const name = (error as { constructor?: { name?: unknown } } | null)
    ?.constructor?.name;
  return typeof name === "string" ? name : typeof error;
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
 * Ajoute un souhait. Ordre : validation, aperçu du lien (hors transaction, 4 s au plus), puis création par
 * `wishlist.addItem` (une transaction courte), puis image dans une seconde transaction. Aucune transaction
 * ouverte pendant l'appel réseau ; l'échec de l'aperçu ou de l'image crée le souhait sans image. Titre :
 * saisi, sinon celui de l'aperçu (champ vide seulement), sinon le nom du site du lien (`siteTitle`, passé
 * ensuite par la validation normale du titre) ; sans lien, ou si le nom du site est vide, refus normal
 * (invalid_params), aucun souhait vide.
 */
export async function addWishlistItem(
  input: unknown,
  options?: { fillFromPreview?: boolean },
): Promise<WishlistActionResult> {
  const { session, token } = await requireSessionWithToken();
  // `false` (formulaire dont l'aperçu a déjà abouti) : prix et marque jamais complétés par le serveur ;
  // toute autre valeur que le booléen `false` est ignorée (défaut : compléter).
  const fillFromPreview =
    (options as { fillFromPreview?: unknown } | null | undefined)
      ?.fillFromPreview !== false;
  let raw: Record<string, unknown>;
  let link: string | undefined;
  try {
    raw = withTrimmedPrice(input) as Record<string, unknown>;
    // Une entrée qui n'est pas un objet est refusée par parseAddInput (invalid_params) ; ici, lecture sûre.
    const hasLink = raw?.url !== undefined && raw?.url !== null;
    const emptyTitle =
      hasLink && typeof raw.title === "string" && raw.title.trim() === "";
    // Validation complète avant tout réseau ; un titre vide est remplacé par un témoin le temps de valider le reste.
    link = parseAddInput(emptyTitle ? { ...raw, title: "x" } : raw).url;
  } catch (error) {
    return refused(error);
  }

  const preview = link ? await previewOf(session.userId, link) : null;
  // Titre d'aperçu, sinon nom du site ; vide après coup : le titre reste vide et le module refuse.
  const emptyTitle =
    link !== undefined &&
    typeof raw.title === "string" &&
    raw.title.trim() === "";
  const title = emptyTitle
    ? preview?.title || siteTitle(link ?? "")
    : raw.title;

  // Prix et marque de l'aperçu : seulement si le champ est absent ou vide ; une saisie n'est jamais remplacée.
  // La catégorie (categoryId) n'est jamais posée ici ; le prix repasse par la revalidation du registre.
  const completed: Record<string, unknown> = { ...raw, title };
  if (preview && fillFromPreview) {
    const priceEmpty =
      raw.price === undefined || raw.price === null || raw.price === "";
    // Défensif : parsePreviewPrice ne rend déjà que des entiers de 1 à PRICE_MAX_CENTS.
    const cents = preview.priceCents;
    if (
      priceEmpty &&
      cents !== null &&
      Number.isSafeInteger(cents) &&
      cents > 0 &&
      cents <= PRICE_MAX_CENTS
    ) {
      completed.price = centsToEuros(cents);
    }
    const brandEmpty =
      raw.brand === undefined ||
      raw.brand === null ||
      (typeof raw.brand === "string" && raw.brand.trim() === "");
    if (brandEmpty && preview.brand !== null && preview.brand.trim() !== "") {
      completed.brand = preview.brand;
    }
  }

  const out = await run(
    token,
    session.workspaceId,
    "wishlist.addItem",
    completed,
  );
  if (!out.ok) return out;
  const item = out.result as WishlistItem;
  if (!link) return { ok: true, item };
  return {
    ok: true,
    item: await applyImage(
      token,
      session.workspaceId,
      item,
      preview?.imageUrl ?? null,
      link,
    ),
  };
}

/**
 * Modifie un souhait par `wishlist.updateItem`, qui dit si le lien a CHANGÉ (il efface alors l'image). Alors
 * seulement : aperçu du nouveau lien canonique et pose de l'image (forUrl). Lien inchangé ou retiré : aucun
 * aperçu. Un prix vide (après retrait des espaces) efface le prix.
 */
export async function updateWishlistItem(
  itemId: string,
  patch: unknown,
): Promise<WishlistActionResult> {
  const { session, token } = await requireSessionWithToken();
  let raw: unknown;
  try {
    raw = withTrimmedPrice(patch, true);
    if ((raw as Record<string, unknown> | null)?.price === "") {
      (raw as Record<string, unknown>).price = null;
    }
    parseUpdateInput(raw);
  } catch (error) {
    return refused(error);
  }

  const out = await run(token, session.workspaceId, "wishlist.updateItem", {
    ...(raw as Record<string, unknown>),
    itemId,
  });
  if (!out.ok) return out;
  const { item, linkChanged, link } = out.result as {
    item: WishlistItem;
    linkChanged: boolean;
    link: string | null;
  };
  if (!linkChanged || link === null) return { ok: true, item };
  const preview = await previewOf(session.userId, link);
  return {
    ok: true,
    item: await applyImage(
      token,
      session.workspaceId,
      item,
      preview?.imageUrl ?? null,
      link,
    ),
  };
}

/** Marque acheté ou non (idempotent : `purchased_at` d'un souhait déjà acheté est conservé). */
export async function markPurchased(
  itemId: string,
  purchased: boolean,
): Promise<WishlistActionResult> {
  const { session, token } = await requireSessionWithToken();
  const out = await run(token, session.workspaceId, "wishlist.markPurchased", {
    itemId,
    purchased,
  });
  return out.ok ? { ok: true, item: out.result as WishlistItem } : out;
}

/** Supprime un souhait. Idempotent : un souhait déjà supprimé (autre onglet) n'est pas une erreur. */
export async function removeWishlistItem(
  itemId: string,
): Promise<WishlistActionResult> {
  const { session, token } = await requireSessionWithToken();
  const out = await run(token, session.workspaceId, "wishlist.removeItem", {
    itemId,
  });
  if (out.ok) return { ok: true };
  if (out.code !== "item_not_found") return out;
  refresh();
  return { ok: true };
}
