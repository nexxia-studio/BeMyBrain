import { and, asc, count, desc, eq, isNull } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import {
  shoppingAisleOrder,
  shoppingAisleOverrides,
  shoppingItems,
  shoppingLists,
  shoppingShareLinks,
} from "@/db/schema/shopping";
import { getShareTokenKey } from "@/env";

import type { AisleKey } from "./aisles";
import { parseWorkspace } from "./errors";
import { DEFAULT_LIST_NAME } from "./list-name";
import { reportShareKeyRejected } from "./share-key-report";
import { decryptToken } from "./share-token-crypto";
import {
  groupByAisle,
  resolveAisleOrder,
  type AisleGroup,
  type ShoppingItem,
} from "./list-view";

// Lectures du module shopping (ADR-004). Même contrat que tasks : workspaceId en premier, transaction de
// withUserDb (RLS active) en dernier, filtre explicite sur workspaceId en plus de la RLS (ADR-002).
// Corrections et ordre des rayons sont propres à l'utilisateur : la RLS (user_id = utilisateur connecté)
// est leur filtre, user_id n'étant ni un paramètre ni un droit de l'app.

export { DEFAULT_LIST_NAME };

export type ShoppingList = {
  /** null tant que la liste n'a jamais été créée (une lecture n'écrit rien). */
  id: string | null;
  name: string;
  rev: number;
  /** Ordre complet des 12 rayons de l'utilisateur, masqués compris. */
  order: AisleKey[];
  /** Rayons non vides, dans l'ordre de l'utilisateur ; cochés en bas de leur rayon. */
  aisles: AisleGroup[];
};

/** Corrections de rayon mémorisées par l'utilisateur : libellé normalisé complet → rayon. */
export async function getAisleOverrides(
  workspaceId: string,
  tx: UserTx,
): Promise<Map<string, AisleKey>> {
  const workspace = parseWorkspace(workspaceId);
  const rows = await tx
    .select({
      keyword: shoppingAisleOverrides.keyword,
      aisleKey: shoppingAisleOverrides.aisleKey,
    })
    .from(shoppingAisleOverrides)
    .where(eq(shoppingAisleOverrides.workspaceId, workspace));
  return new Map(rows.map((r) => [r.keyword, r.aisleKey as AisleKey]));
}

/** Ordre des rayons de l'utilisateur (mémorisé, complété par l'ordre par défaut). */
export async function getAisleOrder(
  workspaceId: string,
  tx: UserTx,
): Promise<AisleKey[]> {
  const workspace = parseWorkspace(workspaceId);
  const [row] = await tx
    .select({ keys: shoppingAisleOrder.aisleKeys })
    .from(shoppingAisleOrder)
    .where(eq(shoppingAisleOrder.workspaceId, workspace));
  return resolveAisleOrder(row?.keys);
}

export async function getShoppingList(
  workspaceId: string,
  tx: UserTx,
): Promise<ShoppingList> {
  const workspace = parseWorkspace(workspaceId);
  const [list] = await tx
    .select({
      id: shoppingLists.id,
      name: shoppingLists.name,
      rev: shoppingLists.rev,
    })
    .from(shoppingLists)
    .where(eq(shoppingLists.workspaceId, workspace));
  const order = await getAisleOrder(workspace, tx);
  if (!list) {
    return { id: null, name: DEFAULT_LIST_NAME, rev: 0, order, aisles: [] };
  }

  const rows = await tx
    .select({
      id: shoppingItems.id,
      label: shoppingItems.label,
      aisleKey: shoppingItems.aisleKey,
      checkedAt: shoppingItems.checkedAt,
      addedByGuest: shoppingItems.addedByGuest,
    })
    .from(shoppingItems)
    .where(
      and(
        eq(shoppingItems.workspaceId, workspace),
        eq(shoppingItems.listId, list.id),
      ),
    )
    .orderBy(asc(shoppingItems.createdAt), asc(shoppingItems.id));
  const items: ShoppingItem[] = rows.map((r) => ({
    ...r,
    aisleKey: r.aisleKey as AisleKey,
  }));

  return { ...list, order, aisles: groupByAisle(items, order) };
}

/**
 * Canal temps réel et `rev` courants de la liste du workspace, null sans liste. Lu APRÈS le commit d'une
 * écriture pour publier `{ rev }` (la donnée du signal vient de la base, jamais du client).
 */
export async function getShoppingChannel(
  workspaceId: string,
  tx: UserTx,
): Promise<{ channelId: string; rev: number } | null> {
  const workspace = parseWorkspace(workspaceId);
  const [row] = await tx
    .select({ channelId: shoppingLists.channelId, rev: shoppingLists.rev })
    .from(shoppingLists)
    .where(eq(shoppingLists.workspaceId, workspace));
  return row ?? null;
}

/** Nombre d'articles montrés par la tuile du tableau de bord. */
export const SUMMARY_ITEM_LIMIT = 3;

export type ShoppingSummary = {
  /** Articles à acheter (non cochés), tous rayons confondus. */
  count: number;
  /** Libellés des premiers articles à acheter, par ordre d'ajout (au plus SUMMARY_ITEM_LIMIT). */
  first: string[];
};

/** Résumé de la liste pour la tuile du tableau de bord : lecture seule, une liste jamais créée donne 0. */
export async function getShoppingSummary(
  workspaceId: string,
  tx: UserTx,
): Promise<ShoppingSummary> {
  const workspace = parseWorkspace(workspaceId);
  const open = and(
    eq(shoppingItems.workspaceId, workspace),
    isNull(shoppingItems.checkedAt),
  );
  const [total] = await tx
    .select({ value: count() })
    .from(shoppingItems)
    .where(open);
  const rows = await tx
    .select({ label: shoppingItems.label })
    .from(shoppingItems)
    .where(open)
    .orderBy(asc(shoppingItems.createdAt), asc(shoppingItems.id))
    .limit(SUMMARY_ITEM_LIMIT);
  return { count: total?.value ?? 0, first: rows.map((r) => r.label) };
}

// Partage (tâche 25). SEULE lecture de token_ciphertext du module : readActiveShareLink, appelée par
// revealShareLink (qui déchiffre) et par getShareStatus (qui n'en tire qu'un booléen, jamais renvoyé).
// token_hash n'est jamais lisible (aucun droit) : toujours des colonnes explicites.

export type ShareStatus = {
  active: boolean;
  /** Date de création du lien actif, null sans lien actif. */
  createdAt: Date | null;
  /** Le jeton est stocké chiffré : la feuille peut le réafficher. */
  revealable: boolean;
};

async function readActiveShareLink(workspace: string, tx: UserTx) {
  const [row] = await tx
    .select({
      id: shoppingShareLinks.id,
      createdAt: shoppingShareLinks.createdAt,
      tokenCiphertext: shoppingShareLinks.tokenCiphertext,
    })
    .from(shoppingShareLinks)
    .where(
      and(
        eq(shoppingShareLinks.workspaceId, workspace),
        isNull(shoppingShareLinks.revokedAt),
      ),
    )
    .orderBy(desc(shoppingShareLinks.createdAt))
    .limit(1);
  return row;
}

/** État du lien : ni jeton, ni hachage, ni chiffré. */
export async function getShareStatus(
  workspaceId: string,
  tx: UserTx,
): Promise<ShareStatus> {
  const workspace = parseWorkspace(workspaceId);
  const row = await readActiveShareLink(workspace, tx);
  if (!row) return { active: false, createdAt: null, revealable: false };
  return {
    active: true,
    createdAt: row.createdAt,
    revealable: row.tokenCiphertext !== null,
  };
}

export type RevealResult =
  | { revealable: true; token: string }
  /** keyRejected : SHARE_TOKEN_KEY posée mais le déchiffrement échoue (clé changée ou illisible). */
  | { revealable: false; keyRejected: boolean };

/** Réaffiche le jeton du lien ACTIF seulement (un lien révoqué ne se révèle jamais). */
export async function revealShareLink(
  workspaceId: string,
  tx: UserTx,
): Promise<RevealResult> {
  const workspace = parseWorkspace(workspaceId);
  const row = await readActiveShareLink(workspace, tx);
  if (!row?.tokenCiphertext) return { revealable: false, keyRejected: false };
  const opened = decryptToken(row.tokenCiphertext, row.id);
  if (opened.ok) return { revealable: true, token: opened.token };
  const keyRejected = getShareTokenKey() !== undefined;
  if (keyRejected) reportShareKeyRejected("decrypt");
  return { revealable: false, keyRejected };
}
