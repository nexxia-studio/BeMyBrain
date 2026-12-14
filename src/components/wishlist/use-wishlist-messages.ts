import { useTranslations } from "next-intl";

import type { Settled } from "@/lib/settle-action";
import type { WishlistErrorCode } from "@/modules/wishlist/errors";

type Result = { ok: true } | { ok: false; code?: WishlistErrorCode };

// Codes connus de l'écran (un test les compare à ceux du module et aux messages FR/EN). `errors.ts` n'est pas
// importé ici : il tire zod dans le bundle client (violation CSP « eval » en production, docs/gotchas.md).
const KNOWN_CODES: Record<WishlistErrorCode, true> = {
  invalid_params: true,
  title_too_long: true,
  brand_too_long: true,
  invalid_price: true,
  invalid_url: true,
  category_not_found: true,
  item_not_found: true,
};

export const WISHLIST_ERROR_CODES = Object.keys(KNOWN_CODES);

const isCode = (code: string): code is WishlistErrorCode =>
  Object.hasOwn(KNOWN_CODES, code);

/**
 * Message d'échec d'une action de l'écran, traduit : le code du module (`wishlist.errors.<code>`) quand le
 * serveur en donne un, sinon « Pas enregistré » (panne, pare-feu, session : `settleAction` a rendu `ok: false`).
 * `null` si c'est enregistré. Jamais de texte venu du serveur.
 */
export function useWishlistMessages() {
  const tErrors = useTranslations("wishlist.errors");
  const t = useTranslations("wishlist");
  return {
    failureOf(outcome: Settled<Result>): string | null {
      if (!outcome.ok) return t("form.notSaved");
      if (outcome.value.ok) return null;
      const code = outcome.value.code;
      return code !== undefined && isCode(code)
        ? tErrors(code)
        : t("form.notSaved");
    },
  };
}
