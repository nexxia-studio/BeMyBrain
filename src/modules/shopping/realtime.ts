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
const SERVER_AGENT = "ably-pubsub-server";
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

// Un seul signalement Sentry par raison et par processus (message fixe, aucune valeur) : une panne d'Ably ne doit
// pas noyer Sentry, et une raison bénigne ne masque pas une autre. Une écriture réussie n'est jamais annoncée
// comme échouée. Le journal garde une ligne par échec.
const reported = new Set<RealtimeFailure>();

export type RealtimeFailure = "key" | "network" | "rejected" | "read";

/** Signalement à message fixe (une fois par raison et par processus à Sentry, une ligne de journal par échec), sans valeur. */
export function reportRealtimeFailure(reason: RealtimeFailure): void {
  const label = reason === "read" ? "lecture du signal" : "publication";
  console.error(`[realtime] ${label} en échec`, { reason });
  if (reported.has(reason)) return;
  reported.add(reason);
  captureException(
    new Error(
      reason === "read"
        ? "Lecture du signal temps réel en échec"
        : "Publication temps réel en échec",
    ),
    { tags: { module: "shopping", reason } },
  );
}

/** Pour les tests : remet les drapeaux « déjà signalé » à zéro. */
export function resetRealtimeReports(): void {
  reported.clear();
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
          // Déclare le côté serveur (même marqueur que `@ably/pubsub-server`, qui ajoute en plus l'agent de la bibliothèque) : sans elle, un compte MAU refuse la
          // publication par clé (40161 « requires an identified client », vérifié 2026-11-29, ADR-011).
          "ably-agent": SERVER_AGENT,
        },
        // Message sans nom : `{ rev }` seul.
        body: JSON.stringify({ data: { rev } }),
        signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
        cache: "no-store",
      },
    );
    // Corps non lu : on libère la connexion.
    await response.body?.cancel();
    if (!response.ok) reportRealtimeFailure("rejected");
  } catch {
    // L'erreur n'est pas lue : elle peut citer l'URL ou la clé (règle sentry.md).
    reportRealtimeFailure("network");
  }
}

export type SubscribeRole = "owner" | "guest";

/** clientId pseudonyme et stable : `<rôle>-<16 hex d'un HMAC du canal>`, jamais de donnée personnelle. */
function createClientId(
  secret: string,
  channel: string,
  role: SubscribeRole,
): string {
  const digest = createHmac("sha256", secret)
    .update(`client\n${role}\n${channel}`, "utf8")
    .digest("hex");
  return `${role}-${digest.slice(0, 16)}`;
}

/** Demande de jeton signée, à remettre au SDK du navigateur (`authCallback`), qui l'échange auprès d'Ably. */
export type SubscribeTokenRequest = {
  keyName: string;
  ttl: number;
  capability: string;
  clientId: string;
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
 * l'émet), 10 minutes, ni `publish`, ni `presence`, ni `history`. Le jeton porte un clientId pseudonyme, stable
 * par liste et par rôle (`owner` ou `guest`) : le client navigateur d'Ably 3.x (`@ably/pubsub-device`) est refusé
 * sans clientId sur un compte MAU (ADR-011). Dérivé du canal par HMAC (aucune donnée personnelle) : une liste et
 * un rôle = un seul MAU, et le même identifiant à chaque renouvellement. L'appelant a déjà vérifié
 * l'accès (session du propriétaire, ou lien d'invité valide non révoqué) et lu `channelId` en base.
 * null sans ABLY_API_KEY (ou clé inutilisable : signalée). `channelId` invalide → lève.
 */
export function createSubscribeAuth(
  channelId: string,
  role: SubscribeRole,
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
  // Texte signé : keyName, ttl, capability, clientId, timestamp, nonce, chacun suivi d'un retour à la ligne.
  const clientId = createClientId(credentials.secret, channel, role);
  const signText = `${credentials.keyName}\n${TOKEN_TTL_MS}\n${capability}\n${clientId}\n${now}\n${nonce}\n`;
  const mac = createHmac("sha256", credentials.secret)
    .update(signText, "utf8")
    .digest("base64");
  return {
    channel,
    tokenRequest: {
      keyName: credentials.keyName,
      ttl: TOKEN_TTL_MS,
      capability,
      clientId,
      timestamp: now,
      nonce,
      mac,
    },
  };
}
