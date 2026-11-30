import { DomainError, INVALID_PARAMS_MESSAGE } from "@/lib/errors";
import { uuidSchema } from "@/modules/core/schemas";

export type BucketErrorCode =
  /** Paramètre refusé : aucune requête n'est envoyée. */
  | "invalid_params"
  /** Intitulé de plus de 120 caractères après nettoyage. */
  | "title_too_long"
  /** Catégorie introuvable dans ce workspace et cette liste (autre workspace compris). */
  | "category_not_found"
  /** Élément introuvable dans ce workspace. */
  | "item_not_found";

export class BucketError extends DomainError {
  declare readonly code: BucketErrorCode;
  constructor(code: BucketErrorCode) {
    super(code);
    // En dur : résiste à la minification (voir DomainError).
    this.name = "BucketError";
  }
}

/** Messages anglais lisibles par un modèle (canal assistant) ; l'UI traduit par `code`. */
export const BUCKET_ERROR_MESSAGES: Record<BucketErrorCode, string> = {
  invalid_params: INVALID_PARAMS_MESSAGE,
  title_too_long: "A bucket list title is limited to 120 characters.",
  category_not_found: "This category does not exist.",
  item_not_found: "This bucket list item does not exist.",
};

function parseUuid(value: unknown): string {
  const result = uuidSchema.safeParse(value);
  if (!result.success) throw new BucketError("invalid_params");
  return result.data;
}

/** Workspace de la session : un uuid, sinon invalid_params avant toute requête. */
export const parseWorkspace = parseUuid;
export const parseItemId = parseUuid;
export const parseCategoryId = parseUuid;
