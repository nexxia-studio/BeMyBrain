import "server-only";

import { unstable_rethrow } from "next/navigation";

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
 * Lecture de la liste du lien, appelée par la page seule (la garde 404 est dans la page, pas le layout), donc
 * sans `cache` de React ; à remettre si un second appelant arrive (tâche 34). Un jeton mal formé ne touche pas la base.
 */
export async function loadGuestList(token: string): Promise<GuestLoad> {
  {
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
  }
}
