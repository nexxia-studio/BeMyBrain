"use server";

import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";

import { appOrigin } from "@/lib/auth/return-path";
import { requireSessionWithToken } from "@/lib/session";
import { renderShareQr } from "@/modules/shopping/share-qr";

import { runWebAction } from "../../web-action";

/**
 * Ce que la feuille « Partager » affiche. Le jeton n'existe que dans `url` (lien composé ici) : ni hachage, ni
 * chiffré, ni identifiant de lien ne sortent de ce fichier.
 * - `none` : pas de lien actif ; - `link` : lien et QR, `revealable` faux = montré cette fois seulement ;
 * - `hidden` : lien actif que la clé ne permet pas d'afficher (« régénérer pour l'afficher ici »).
 */
export type ShareView =
  | { state: "none" }
  | { state: "link"; url: string; qr: string; revealable: boolean }
  | { state: "hidden"; keyRejected: boolean };

export type ShareActionResult = { ok: true; view: ShareView } | { ok: false };

const FAILED: ShareActionResult = { ok: false };
// Jeton de 32 octets en base64url (43 caractères) : seule forme qui entre dans une URL sans encodage.
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{16,128}$/;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Origine du lien. Production : `VERCEL_PROJECT_PRODUCTION_URL` (variable système de Vercel, hôte sans schéma,
 * toujours en https), jamais les en-têtes : un `x-forwarded-host` forgé n'y change rien. Preview et local : les
 * en-têtes de la requête (`appOrigin`), les URL de preview changent. Variable absente en production : retombe
 * sur `appOrigin`. Si un domaine personnalisé est branché, cette variable peut rester le domaine Vercel du projet.
 */
function linkOrigin(requestHeaders: Pick<Headers, "get">): string | null {
  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (process.env.VERCEL_ENV === "production" && productionHost) {
    try {
      const url = new URL(`https://${productionHost}`);
      if (url.host === productionHost) return url.origin;
    } catch {
      // hôte illisible : retombe sur les en-têtes.
    }
  }
  return appOrigin(requestHeaders);
}

/**
 * Lien et QR d'un jeton. Origine : `linkOrigin` (production : variable système ; sinon en-têtes de la requête,
 * `appOrigin`), jamais un argument du client : aucune action de ce fichier n'en prend. Origine illisible ou jeton de forme inattendue :
 * `null`, l'écran affiche l'échec.
 */
async function linkView(
  token: unknown,
  revealable: boolean,
): Promise<ShareView | null> {
  if (typeof token !== "string" || !TOKEN_FORMAT.test(token)) return null;
  const origin = linkOrigin(await headers());
  if (!origin) return null;
  const url = `${origin}/l/${token}`;
  return { state: "link", url, qr: renderShareQr(url), revealable };
}

async function reveal(
  sessionToken: string,
  workspaceId: string,
): Promise<ShareView | null> {
  const outcome = await runWebAction(
    sessionToken,
    workspaceId,
    "app",
    "shopping.revealShareLink",
    {},
  );
  if (!outcome.ok) return null;
  const result = record(outcome.result);
  if (result?.revealable === true) return linkView(result.token, true);
  return { state: "hidden", keyRejected: result?.keyRejected === true };
}

/** Un lien actif est réaffiché par `revealShareLink` ; sinon « pas de lien ». */
async function currentView(
  sessionToken: string,
  workspaceId: string,
): Promise<ShareView | null> {
  const status = await runWebAction(
    sessionToken,
    workspaceId,
    "app",
    "shopping.getShareStatus",
    {},
  );
  if (!status.ok) return null;
  if (record(status.result)?.active !== true) return { state: "none" };
  return reveal(sessionToken, workspaceId);
}

async function createdView(
  sessionToken: string,
  workspaceId: string,
  name: string,
): Promise<ShareView | null> {
  const outcome = await runWebAction(
    sessionToken,
    workspaceId,
    "app",
    name,
    {},
  );
  if (!outcome.ok) return null;
  const result = record(outcome.result);
  // Création : un lien actif existait déjà (double envoi) → on le réaffiche, rien n'est recréé.
  if (result?.created === false) return reveal(sessionToken, workspaceId);
  return linkView(result?.token, result?.revealable === true);
}

/**
 * Une Server Action par geste de la feuille, toutes via le registre (ADR-009, `shopping.*Share*`). Chacune appelle
 * `requireSessionWithToken()` en première instruction, hors du `try` (renvoi vers /login sans session) ; le workspace
 * vient de la session et aucune n'a d'argument. Erreur de contrôle de Next relancée d'abord ; toute autre panne :
 * `{ ok: false }` et un journal fixe, sans l'erreur (elle peut porter le jeton ou la requête).
 * Côté client : appeler par `settleAction`.
 */
async function respond(
  { session, token }: { session: { workspaceId: string }; token: string },
  build: (
    sessionToken: string,
    workspaceId: string,
  ) => Promise<ShareView | null>,
): Promise<ShareActionResult> {
  try {
    const view = await build(token, session.workspaceId);
    return view ? { ok: true, view } : FAILED;
  } catch (error) {
    unstable_rethrow(error);
    console.error("[share] action de partage en échec");
    return FAILED;
  }
}

/** Ouverture de la feuille : l'état courant (lien réaffiché, caché ou absent). */
export async function loadShoppingShare(): Promise<ShareActionResult> {
  const auth = await requireSessionWithToken();
  return respond(auth, currentView);
}

export async function createShoppingShareLink(): Promise<ShareActionResult> {
  const auth = await requireSessionWithToken();
  return respond(auth, (token, workspaceId) =>
    createdView(token, workspaceId, "shopping.createShareLink"),
  );
}

export async function regenerateShoppingShareLink(): Promise<ShareActionResult> {
  const auth = await requireSessionWithToken();
  return respond(auth, (token, workspaceId) =>
    createdView(token, workspaceId, "shopping.regenerateShareLink"),
  );
}

export async function revokeShoppingShareLink(): Promise<ShareActionResult> {
  const auth = await requireSessionWithToken();
  return respond(auth, async (token, workspaceId) => {
    const outcome = await runWebAction(
      token,
      workspaceId,
      "app",
      "shopping.revokeShareLink",
      {},
    );
    return outcome.ok ? { state: "none" } : null;
  });
}
