import "server-only";

import { createHmac, randomBytes } from "node:crypto";

import { captureException } from "@sentry/nextjs";

import { getAblyApiKey } from "@/env";

import { channelName } from "./channel-name";

// Temps réel des listes (ADR-011) : Ably en simple signal. Le message ne porte que `{ rev }` ; la donnée passe
// toujours par nos chemins sécurisés (relecture). Côté serveur, AUCUN SDK : l'API REST d'Ably par `fetch`
// (publication) et un jeton signé à la main (HMAC-SHA256, même texte signé que `auth.createTokenRequest` du SDK,
// verrouillé par realtime.test.ts). Le SDK `ably` n'est chargé que par le navigateur, à la demande (tâche 31).
// ABLY_API_KEY est optionnelle : sans elle, tout est ignoré, la liste se rattrape par relecture.
// La clé ne sort jamais : ni message d'erreur, ni journal, ni résultat, ni URL (en-tête Authorization seulement).

const ABLY_REST_URL = "https://rest.ably.io";
// Délai court : la publication a lieu après l'écriture, elle ne doit jamais retenir la réponse longtemps.
const PUBLISH_TIMEOUT_MS = 2000;
/** Durée d'un jeton d'abonnement (spec : 10 minutes, renouvelé tant que l'accès existe). */
export const TOKEN_TTL_MS = 10 * 60 * 1000;

type Credentials = { keyName: string; secret: string };

function readCredentials(key: string): Credentials | null {
  const colon = key.indexOf(":");
  if (colon <= 0 || colon === key.length - 1) return null;
  return { keyName: key.slice(0, colon), secret: key.slice(colon + 1) };
}

// Un seul signalement Sentry par processus (message fixe, aucune valeur) : une panne d'Ably ne doit pas noyer
// Sentry, une écriture réussie n'est jamais annoncée comme échouée. Le journal garde une ligne par échec.
let reported = false;

export type RealtimeFailure = "key" | "network" | "rejected" | "read";

/** Signalement à message fixe (une fois par processus à Sentry, une ligne de journal par échec), sans valeur. */
export function reportRealtimeFailure(reason: RealtimeFailure): void {
  console.error("[realtime] publication en échec", { reason });
  if (reported) return;
  reported = true;
  captureException(new Error("Publication temps réel en échec"), {
    tags: { module: "shopping", reason },
  });
}

/** Pour les tests : remet le drapeau « déjà signalé » à zéro. */
export function resetRealtimeReports(): void {
  reported = false;
}

/**
 * Publie `{ rev }` sur le canal préfixé de la liste. À appeler APRÈS le commit de l'écriture (un abonné qui
 * relirait avant verrait l'ancien état). Ne lève jamais : sans clé, ignoré sans bruit ; en échec (réseau,
 * délai, refus d'Ably, canal invalide), signalé une fois puis ignoré.
 */
export async function publishRev(
  channelId: string,
  rev: number,
): Promise<void> {
  const key = getAblyApiKey();
  if (!key) return;
  if (!Number.isSafeInteger(rev) || rev < 0) return;
  try {
    if (!readCredentials(key)) return reportRealtimeFailure("key");
    const channel = channelName(channelId);
    const response = await fetch(
      `${ABLY_REST_URL}/channels/${encodeURIComponent(channel)}/messages`,
      {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(key).toString("base64")}`,
          "content-type": "application/json",
        },
        // Message sans nom : `{ rev }` seul.
        body: JSON.stringify({ data: { rev } }),
        signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
        cache: "no-store",
      },
    );
    if (!response.ok) reportRealtimeFailure("rejected");
  } catch {
    // L'erreur n'est pas lue : elle peut citer l'URL ou la clé (règle sentry.md).
    reportRealtimeFailure("network");
  }
}

/** Demande de jeton signée, à remettre au SDK du navigateur (`authCallback`), qui l'échange auprès d'Ably. */
export type SubscribeTokenRequest = {
  keyName: string;
  ttl: number;
  capability: string;
  timestamp: number;
  nonce: string;
  mac: string;
};

export type SubscribeAuth = {
  /** Nom complet du canal (préfixé) : le client s'abonne à celui-ci, rien d'autre. */
  channel: string;
  tokenRequest: SubscribeTokenRequest;
};

/**
 * Jeton d'abonnement d'une liste : `subscribe` seul, UN canal (le canal préfixé de l'environnement qui
 * l'émet), 10 minutes, ni `publish`, ni `presence`, ni `history`, aucun clientId. L'appelant a déjà vérifié
 * l'accès (session du propriétaire, ou lien d'invité valide non révoqué) et lu `channelId` en base.
 * null sans ABLY_API_KEY (ou clé inutilisable : signalée). `channelId` invalide → lève.
 */
export function createSubscribeAuth(
  channelId: string,
  now: number = Date.now(),
): SubscribeAuth | null {
  const key = getAblyApiKey();
  if (!key) return null;
  const credentials = readCredentials(key);
  const channel = channelName(channelId);
  if (!credentials) {
    reportRealtimeFailure("key");
    return null;
  }
  // Un seul canal : la forme canonique (clés triées) est celle de l'unique clé.
  const capability = JSON.stringify({ [channel]: ["subscribe"] });
  const nonce = randomBytes(16).toString("hex");
  // Texte signé : keyName, ttl, capability, clientId (vide), timestamp, nonce, chacun suivi d'un retour à la ligne.
  const signText = `${credentials.keyName}\n${TOKEN_TTL_MS}\n${capability}\n\n${now}\n${nonce}\n`;
  const mac = createHmac("sha256", credentials.secret)
    .update(signText, "utf8")
    .digest("base64");
  return {
    channel,
    tokenRequest: {
      keyName: credentials.keyName,
      ttl: TOKEN_TTL_MS,
      capability,
      timestamp: now,
      nonce,
      mac,
    },
  };
}
