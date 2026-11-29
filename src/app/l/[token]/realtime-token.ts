"use server";

// Jeton d'abonnement temps réel de l'invité. Publique par construction (comme actions.ts) : le jeton du lien est
// la seule preuve ; listée dans tests/lint/server-actions.test.ts, sans requireSession. Le canal vient de la base
// (`guest.read_list`, lien valide non révoqué), jamais du client : le seul argument est le jeton du lien. Jeton
// Ably `subscribe` seul sur ce canal, 10 minutes. Lien inconnu ou révoqué : aucun jeton.
import { unstable_rethrow } from "next/navigation";

import { guestReadList } from "@/db/guest-db";
import { createSubscribeAuth } from "@/modules/shopping/realtime";
import type { RealtimeTokenResult } from "@/modules/shopping/realtime-token-result";

import { guestCodeOf, reportGuestFailure } from "./errors";
import { allowRealtimeToken } from "./rate-limit";
import { hashGuestToken, isGuestTokenForm } from "./token";

export async function getGuestRealtimeToken(
  token: string,
): Promise<RealtimeTokenResult> {
  if (!isGuestTokenForm(token)) return { ok: false, code: "invalid-link" };
  const tokenHash = hashGuestToken(token);
  if (!allowRealtimeToken(tokenHash))
    return { ok: false, code: "rate-limited" };
  try {
    const list = await guestReadList(tokenHash);
    const auth = createSubscribeAuth(list.channel_id, "guest");
    return auth ? { ok: true, ...auth } : { ok: false, code: "unavailable" };
  } catch (error) {
    unstable_rethrow(error);
    const code = guestCodeOf(error);
    if (code === "invalid-link") return { ok: false, code };
    // Refus attendu ou panne : un code fixe, le détail seulement au journal (sans jeton ni valeur).
    if (code === "unavailable" || code === "isolation")
      reportGuestFailure(error, "realtime-token");
    return { ok: false, code: "unavailable" };
  }
}
