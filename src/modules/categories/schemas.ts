import { CategoriesError, parseCategoryId, parseKind } from "./errors";
import type { CategoryKind } from "./base";
import { cleanCategoryName } from "./label";

// Entrée de saveCategory, validée à la main (pas de zod : même contrat que le reste du module). Champs
// connus seulement : `key` (ou tout autre champ, `workspaceId` compris) est refusé, jamais ignoré en silence.

export type SaveCategoryInput = {
  /** Absent : création d'une catégorie d'Antoine. Présent : renommage. */
  id?: string;
  kind: CategoryKind;
  /** null (renommage seulement) : retour au libellé traduit d'une catégorie de base. */
  name: string | null;
};

const ALLOWED = new Set(["id", "kind", "name"]);

export function parseSaveCategoryInput(input: unknown): SaveCategoryInput {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new CategoriesError("invalid_params");
  }
  const record = input as Record<string, unknown>;
  if (Object.keys(record).some((k) => !ALLOWED.has(k))) {
    throw new CategoriesError("invalid_params");
  }
  const kind = parseKind(record.kind);
  const id = record.id === undefined ? undefined : parseCategoryId(record.id);
  if (record.name === null) {
    // Créer sans nom n'a pas de sens.
    if (id === undefined) throw new CategoriesError("invalid_params");
    return { id, kind, name: null };
  }
  const name = cleanCategoryName(record.name);
  return id === undefined ? { kind, name } : { id, kind, name };
}
