import { and, count, eq, isNull } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { wishlistItems } from "@/db/schema/lists";

import { parseItemId, parseWorkspace } from "./errors";
import { splitAndSort, type WishlistItem } from "./order";
import type { Priority } from "./schemas";

// Lectures du module wishlist (ADR-004). workspaceId en premier, transaction de withUserDb en dernier,
// filtre explicite sur workspaceId en plus de la RLS (ADR-002). Une lecture n'écrit rien : les catégories de
// base sont posées par ensureBaseCategories, appelé par addItem. `priceCents` est rendu tel quel (entier).

export type { WishlistItem } from "./order";

const columns = {
  id: wishlistItems.id,
  title: wishlistItems.title,
  url: wishlistItems.url,
  imageUrl: wishlistItems.imageUrl,
  brand: wishlistItems.brand,
  priceCents: wishlistItems.priceCents,
  priority: wishlistItems.priority,
  categoryId: wishlistItems.categoryId,
  purchasedAt: wishlistItems.purchasedAt,
  createdAt: wishlistItems.createdAt,
};

// La base garantit la liste par CHECK ; le type de colonne reste `string`.
const typed = (
  rows: Array<Omit<WishlistItem, "priority"> & { priority: string }>,
) => rows.map((r) => ({ ...r, priority: r.priority as Priority }));

/** Souhaits du workspace : non achetés (priorité, récents d'abord) et achetés (à part). */
export async function listWishlistItems(
  workspaceId: string,
  tx: UserTx,
): Promise<{ open: WishlistItem[]; purchased: WishlistItem[] }> {
  const workspace = parseWorkspace(workspaceId);
  const rows = await tx
    .select(columns)
    .from(wishlistItems)
    .where(eq(wishlistItems.workspaceId, workspace));
  return splitAndSort(typed(rows));
}

/** Nombre de souhaits non achetés du workspace (tuile du tableau de bord) ; une liste vide donne 0. */
export async function countUnpurchased(
  workspaceId: string,
  tx: UserTx,
): Promise<number> {
  const workspace = parseWorkspace(workspaceId);
  const [row] = await tx
    .select({ value: count() })
    .from(wishlistItems)
    .where(
      and(
        eq(wishlistItems.workspaceId, workspace),
        isNull(wishlistItems.purchasedAt),
      ),
    );
  return row?.value ?? 0;
}

/** Un souhait du workspace, ou null (autre workspace ou inconnu). */
export async function getWishlistItem(
  workspaceId: string,
  id: string,
  tx: UserTx,
): Promise<WishlistItem | null> {
  const workspace = parseWorkspace(workspaceId);
  const itemId = parseItemId(id);
  const rows = await tx
    .select(columns)
    .from(wishlistItems)
    .where(
      and(
        eq(wishlistItems.workspaceId, workspace),
        eq(wishlistItems.id, itemId),
      ),
    );
  return typed(rows)[0] ?? null;
}

/**
 * Comme getWishlistItem, mais la ligne est verrouillée (`FOR UPDATE`) jusqu'à la fin de la transaction :
 * `updateItem` qui suit relit alors un état d'avant exact, même si une autre modification arrive en même
 * temps (le lien d'avant dit si l'aperçu doit être relancé). Réservée à `wishlist.updateItem`.
 */
export async function getWishlistItemForUpdate(
  workspaceId: string,
  id: string,
  tx: UserTx,
): Promise<WishlistItem | null> {
  const workspace = parseWorkspace(workspaceId);
  const itemId = parseItemId(id);
  const rows = await tx
    .select(columns)
    .from(wishlistItems)
    .where(
      and(
        eq(wishlistItems.workspaceId, workspace),
        eq(wishlistItems.id, itemId),
      ),
    )
    .for("update");
  return typed(rows)[0] ?? null;
}
