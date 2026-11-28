import "server-only";

import { unstable_rethrow } from "next/navigation";
import { cache } from "react";

import { GuestDbError, type GuestList, guestReadList } from "@/db/guest-db";

import { reportGuestFailure } from "./errors";
import { hashGuestToken, isGuestTokenForm } from "./token";

export type GuestLoad =
  | { status: "ok"; list: GuestList }
  /** Jeton mal formé, inconnu ou révoqué : indiscernables, `notFound()` (404). */
  | { status: "invalid" }
  /** Base injoignable, `DATABASE_GUEST_URL` absente, verrou : page d'erreur neutre. */
  | { status: "unavailable" };

/**
 * Lecture de la liste du lien, partagée par le layout (garde 404) et la page le temps d'une requête
 * (`cache` de React). Un jeton mal formé ne touche pas la base.
 */
export const loadGuestList = cache(
  async (token: string): Promise<GuestLoad> => {
    if (!isGuestTokenForm(token)) return { status: "invalid" };
    try {
      return { status: "ok", list: await guestReadList(hashGuestToken(token)) };
    } catch (error) {
      unstable_rethrow(error);
      if (error instanceof GuestDbError && error.kind === "invalid-link")
        return { status: "invalid" };
      reportGuestFailure(error, "read");
      return { status: "unavailable" };
    }
  },
);
