"use server";

import { unstable_rethrow } from "next/navigation";

import {
  redirectIfRejectedToken,
  requireSessionWithToken,
} from "@/lib/session";
import { loadShoppingChannel } from "@/modules/shopping/load";
import { createSubscribeAuth } from "@/modules/shopping/realtime";
import type { RealtimeTokenResult } from "@/modules/shopping/realtime-token-result";

/**
 * Jeton d'abonnement temps réel du propriétaire : `subscribe` seul, sur UN canal, celui de SA liste (lu en
 * base pour le workspace de la session, jamais un paramètre : aucun argument), 10 minutes. Le client le
 * renouvelle avant l'expiration. Sans clé Ably ou sans liste : `unavailable`, la page se rattrape par relecture.
 */
export async function getShoppingRealtimeToken(): Promise<RealtimeTokenResult> {
  const { session, token } = await requireSessionWithToken();
  try {
    const list = await loadShoppingChannel(token, session.workspaceId);
    if (!list) return { ok: false, code: "unavailable" };
    const auth = createSubscribeAuth(list.channelId, "owner");
    return auth ? { ok: true, ...auth } : { ok: false, code: "unavailable" };
  } catch (error) {
    unstable_rethrow(error);
    // Jeton expiré entre la garde et la base : renvoi vers /login, pas une panne.
    await redirectIfRejectedToken(error);
    // Journal sans l'erreur (le pilote y porte hôte et mot de passe).
    console.error("[realtime] jeton propriétaire en échec");
    return { ok: false, code: "unavailable" };
  }
}
