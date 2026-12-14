import { DomainError, INVALID_PARAMS_MESSAGE } from "@/lib/errors";
import { uuidSchema } from "@/modules/core/schemas";

export type WishlistErrorCode =
  /** Paramètre refusé : aucune requête n'est envoyée. */
  | "invalid_params"
  /** Titre de plus de 120 caractères après nettoyage. */
  | "title_too_long"
  /** Marque de plus de 60 caractères après nettoyage. */
  | "brand_too_long"
  /** Prix : euros avec au plus deux décimales, de 0 à 1 000 000. */
  | "invalid_price"
  /** Lien : https:// seulement, 2048 caractères au plus, sans identifiants. */
  | "invalid_url"
  /** Catégorie introuvable dans ce workspace et cette liste (autre workspace compris). */
  | "category_not_found"
  /** Souhait introuvable dans ce workspace. */
  | "item_not_found";

export class WishlistError extends DomainError {
  declare readonly code: WishlistErrorCode;
  constructor(code: WishlistErrorCode) {
    super(code);
    // En dur : résiste à la minification (voir DomainError).
    this.name = "WishlistError";
  }
}

/** Messages anglais lisibles par un modèle (canal assistant) ; l'UI traduit par `code`. */
export const WISHLIST_ERROR_MESSAGES: Record<WishlistErrorCode, string> = {
  invalid_params: INVALID_PARAMS_MESSAGE,
  title_too_long: "A wish title is limited to 120 characters.",
  brand_too_long: "A wish brand is limited to 60 characters.",
  invalid_price:
    "The price must be in euros with at most two decimals, between 0 and 1000000.",
  invalid_url:
    "The link must start with https://, hold at most 2048 characters and carry no credentials.",
  category_not_found: "This category does not exist.",
  item_not_found: "This wish does not exist.",
};

function parseUuid(value: unknown): string {
  const result = uuidSchema.safeParse(value);
  if (!result.success) throw new WishlistError("invalid_params");
  return result.data;
}

/** Workspace de la session : un uuid, sinon invalid_params avant toute requête. */
export const parseWorkspace = parseUuid;
export const parseItemId = parseUuid;
export const parseCategoryId = parseUuid;
