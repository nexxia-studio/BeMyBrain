import { randomBytes, randomUUID, createHash } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { shoppingLists, shoppingShareLinks } from "@/db/schema/shopping";
import { getShareTokenKey } from "@/env";
import { uuidSchema } from "@/modules/core/schemas";

import { ShoppingError } from "./errors";
import { ensureList, lockList } from "./mutations";
import { getShareStatus, type ShareStatus } from "./queries";
import { reportShareKeyRejected } from "./share-key-report";
import { encryptToken } from "./share-token-crypto";

// Liens de partage : écritures (tâche 25). workspaceId en premier, transaction de withUserDb en dernier.
// Ordre des verrous comme mutations.ts : lockList d'abord, lignes ensuite. Un seul lien actif par liste
// (index unique partiel, 0012). Jamais de select() ni de returning() sans colonnes : app_backend n'a aucun
// droit de lecture sur token_hash (0012) ; token_ciphertext n'est lu que par revealShareLink (queries.ts).
// Publication temps réel : tâche 30, pas ici. `rev` n'avance pas : un lien n'est pas du contenu de liste.

export type NewShareLink = {
  linkId: string;
  /**
   * Jeton en clair, renvoyé à la création et jamais relu hors revealShareLink. Sans clé de chiffrement, c'est la
   * seule fois où il existe : rien n'est stocké.
   */
  token: string;
  /** Stocké chiffré : la feuille pourra le réafficher. */
  revealable: boolean;
  /** SHARE_TOKEN_KEY posée mais refusée : lien non réaffichable, signalé à Sentry. */
  keyRejected: boolean;
};

export type CreateShareResult =
  | ({ created: true } & NewShareLink)
  /** Un lien actif existe déjà : son état, sans jeton. */
  | { created: false; status: ShareStatus };

function parseWorkspace(workspaceId: unknown): string {
  const result = uuidSchema.safeParse(workspaceId);
  if (!result.success) throw new ShoppingError("invalid_params");
  return result.data;
}

/** Insère un lien actif (sous lockList, appelé après révocation éventuelle de l'ancien). */
async function insertLink(
  workspace: string,
  listId: string,
  tx: UserTx,
): Promise<NewShareLink> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  // id posé par le serveur : il sert d'AAD au chiffrement (GRANT INSERT (id), 0015).
  const linkId = randomUUID();
  let ciphertext: string | null = null;
  let keyRejected = false;
  if (getShareTokenKey()) {
    const sealed = encryptToken(token, linkId);
    if (sealed.ok) ciphertext = sealed.ciphertext;
    else {
      keyRejected = true;
      reportShareKeyRejected();
    }
  }
  // INSERT en SQL écrit : GRANT par colonne (une liste de colonnes explicite, aucune valeur « default »).
  await tx.execute(sql`
    insert into ${shoppingShareLinks} (id, workspace_id, list_id, token_hash, token_ciphertext)
    values (${linkId}, ${workspace}, ${listId}, ${tokenHash}, ${ciphertext})`);
  return { linkId, token, revealable: ciphertext !== null, keyRejected };
}

/** Pose revoked_at sur le lien actif ; sans lien actif (déjà révoqué, absent), ne fait rien. */
async function revokeActive(
  workspace: string,
  listId: string,
  tx: UserTx,
): Promise<void> {
  await tx
    .update(shoppingShareLinks)
    .set({ revokedAt: sql`now()` })
    .where(
      and(
        eq(shoppingShareLinks.workspaceId, workspace),
        eq(shoppingShareLinks.listId, listId),
        isNull(shoppingShareLinks.revokedAt),
      ),
    )
    .returning({ id: shoppingShareLinks.id });
}

/** Nouveau canal temps réel : le trigger de 0012 remplace la valeur par gen_random_uuid(). */
async function rotateChannel(
  workspace: string,
  listId: string,
  tx: UserTx,
): Promise<void> {
  await tx
    .update(shoppingLists)
    .set({ channelId: sql`gen_random_uuid()` })
    .where(
      and(
        eq(shoppingLists.workspaceId, workspace),
        eq(shoppingLists.id, listId),
      ),
    );
}

export async function createShareLink(
  workspaceId: string,
  tx: UserTx,
): Promise<CreateShareResult> {
  const workspace = parseWorkspace(workspaceId);
  const list = await ensureList(workspace, tx);
  await lockList(list.id, tx);
  const status = await getShareStatus(workspace, tx);
  if (status.active) return { created: false, status };
  return { created: true, ...(await insertLink(workspace, list.id, tx)) };
}

export async function regenerateShareLink(
  workspaceId: string,
  tx: UserTx,
): Promise<NewShareLink> {
  const workspace = parseWorkspace(workspaceId);
  const list = await ensureList(workspace, tx);
  await lockList(list.id, tx);
  await revokeActive(workspace, list.id, tx);
  const link = await insertLink(workspace, list.id, tx);
  await rotateChannel(workspace, list.id, tx);
  return link;
}

/** Idempotent : sans liste ou sans lien actif, ne lève rien. */
export async function revokeShareLink(
  workspaceId: string,
  tx: UserTx,
): Promise<void> {
  const workspace = parseWorkspace(workspaceId);
  const [list] = await tx
    .select({ id: shoppingLists.id })
    .from(shoppingLists)
    .where(eq(shoppingLists.workspaceId, workspace));
  if (!list) return;
  // Le verrou AVANT revoked_at : une fonction invitée en cours (même verrou) finit avant la révocation.
  await lockList(list.id, tx);
  await revokeActive(workspace, list.id, tx);
  await rotateChannel(workspace, list.id, tx);
}
