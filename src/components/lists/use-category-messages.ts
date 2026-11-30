import { useTranslations } from "next-intl";

import type { Settled } from "@/lib/settle-action";
import type { CategoriesErrorCode } from "@/modules/categories/errors";

export type CategoryActionOutcome =
  { ok: true } | { ok: false; code?: CategoriesErrorCode };

// Codes connus du gestionnaire (un test les compare à ceux du module et aux messages FR/EN). `errors.ts` et
// `label.ts` ne sont pas importés ici : ils tirent zod dans le bundle client (violation CSP « eval » en
// production, docs/gotchas.md). Seuls des `import type` (effacés) viennent du module.
const KNOWN_CODES: Record<CategoriesErrorCode, true> = {
  invalid_params: true,
  label_too_long: true,
  category_not_found: true,
  other_protected: true,
  label_required: true,
  category_in_use: true,
};

export const CATEGORY_ERROR_CODES = Object.keys(KNOWN_CODES);

/** Recopie de `CATEGORY_NAME_MAX` (label.ts), verrouillée par un test. */
export const CATEGORY_NAME_LIMIT = 40;

const isCode = (code: string): code is CategoriesErrorCode =>
  Object.hasOwn(KNOWN_CODES, code);

/**
 * Message d'échec d'une action du gestionnaire : le code du module (`categories.errors.<code>`) quand le
 * serveur en donne un, sinon « Pas enregistré » (panne, pare-feu, session). `null` si c'est enregistré.
 */
export function useCategoryMessages() {
  const tErrors = useTranslations("categories.errors");
  const t = useTranslations("categories.manager");
  return {
    failureOf(outcome: Settled<CategoryActionOutcome>): string | null {
      if (!outcome.ok) return t("notSaved");
      if (outcome.value.ok) return null;
      const code = outcome.value.code;
      return code !== undefined && isCode(code) ? tErrors(code) : t("notSaved");
    },
  };
}
