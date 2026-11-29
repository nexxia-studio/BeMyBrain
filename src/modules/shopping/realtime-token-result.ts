import type { SubscribeTokenRequest } from "./realtime";

// Forme renvoyée par les Server Actions de jeton d'abonnement (propriétaire et invité) ; types seulement,
// importable côté client sans tirer le code serveur. Aucun secret : une demande de jeton signée, valable
// quelques minutes, que le SDK du navigateur échange auprès d'Ably contre un jeton `subscribe` de 10 minutes.
export type RealtimeTokenResult =
  | {
      ok: true;
      /** Nom complet du canal (préfixé par l'environnement) : le seul auquel le client s'abonne. */
      channel: string;
      tokenRequest: SubscribeTokenRequest;
    }
  | {
      ok: false;
      /** `invalid-link` : lien invalide ou révoqué (invité) ; `rate-limited` ; `unavailable` : le reste. */
      code: "invalid-link" | "rate-limited" | "unavailable";
    };
