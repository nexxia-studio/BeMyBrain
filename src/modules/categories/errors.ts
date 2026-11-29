import { DomainError, INVALID_PARAMS_MESSAGE } from "@/lib/errors";
import { uuidSchema } from "@/modules/core/schemas";

import { type CategoryKind, isCategoryKind } from "./base";

export type CategoriesErrorCode =
  /** Paramètre refusé : aucune requête n'est envoyée. */
  | "invalid_params"
  /** Nom de plus de 40 caractères après nettoyage. */
  | "label_too_long"
  /** Catégorie introuvable dans ce workspace et cette liste. */
  | "category_not_found"
  /** « Autre » ne se renomme pas en rien et ne se supprime pas. */
  | "other_protected"
  /** Une catégorie sans clé ne peut pas revenir au libellé traduit (elle n'en a pas). */
  | "label_required"
  /** Un élément a été ajouté pendant la suppression : rien n'est supprimé, réessayer. */
  | "category_in_use";

export class CategoriesError extends DomainError {
  declare readonly code: CategoriesErrorCode;
  constructor(code: CategoriesErrorCode) {
    super(code);
    // En dur : résiste à la minification (voir DomainError).
    this.name = "CategoriesError";
  }
}

/** Messages anglais lisibles par un modèle (canal assistant) ; l'UI traduit par `code`. */
export const CATEGORIES_ERROR_MESSAGES: Record<CategoriesErrorCode, string> = {
  invalid_params: INVALID_PARAMS_MESSAGE,
  label_too_long: "A category name is limited to 40 characters.",
  category_not_found: "This category does not exist.",
  other_protected: "The 'Other' category cannot be deleted.",
  label_required:
    "A category you created needs a name; only a built-in category can go back to its default name.",
  category_in_use:
    "An item was added to this category while it was being deleted. Try again.",
};

/** Workspace de la session : un uuid, sinon invalid_params avant toute requête. */
export function parseWorkspace(workspaceId: unknown): string {
  const result = uuidSchema.safeParse(workspaceId);
  if (!result.success) throw new CategoriesError("invalid_params");
  return result.data;
}

export function parseKind(kind: unknown): CategoryKind {
  if (!isCategoryKind(kind)) throw new CategoriesError("invalid_params");
  return kind;
}

export function parseCategoryId(id: unknown): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new CategoriesError("invalid_params");
  return result.data;
}

const SQLSTATE = /^[0-9A-Z]{5}$/;

/** SQLSTATE d'une erreur du pilote ou de sa cause (Drizzle enveloppe l'erreur) ; src/db n'est pas importable ici. */
export function pgCodeOf(error: unknown): string | undefined {
  for (const candidate of [
    error,
    (error as { cause?: unknown } | null)?.cause,
  ]) {
    const code = (candidate as { code?: unknown } | null)?.code;
    if (typeof code === "string" && SQLSTATE.test(code)) return code;
  }
  return undefined;
}
