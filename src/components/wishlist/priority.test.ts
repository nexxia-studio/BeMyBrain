import { describe, expect, it } from "vitest";

import fr from "../../../messages/fr.json";
import { WISHLIST_ERROR_MESSAGES } from "@/modules/wishlist/errors";
import { PRIORITIES } from "@/modules/wishlist/schemas";

import { WISHLIST_PRIORITIES } from "./priority";
import { WISHLIST_ERROR_CODES } from "./use-wishlist-messages";

describe("listes recopiées côté client (zod interdit dans le bundle client)", () => {
  it("les priorités sont celles du module et ont un libellé", () => {
    expect([...WISHLIST_PRIORITIES]).toEqual([...PRIORITIES]);
    for (const p of PRIORITIES) expect(fr.wishlist.priorities[p]).toBeTruthy();
  });
  it("les codes d'erreur sont ceux du module et ont un message", () => {
    expect([...WISHLIST_ERROR_CODES].sort()).toEqual(
      Object.keys(WISHLIST_ERROR_MESSAGES).sort(),
    );
    for (const code of WISHLIST_ERROR_CODES) {
      expect((fr.wishlist.errors as Record<string, string>)[code]).toBeTruthy();
    }
  });
});
