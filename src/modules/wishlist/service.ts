import { withUserDb } from "@/db/client";

import { setItemImage } from "./image";
import { addItem, removeItem, setItemPurchased, updateItem } from "./mutations";
import { getWishlistItem, type WishlistItem } from "./queries";
import type { AddItemInput, UpdateItemInput } from "./schemas";

// Une transaction courte par appel, ouverte avec le jeton de la session (withUserDb). Les Server Actions de
// l'écran (src/app/(app)/lists/wishlist/actions.ts) n'ont pas le droit d'importer @/db/client (ADR-002) : elles
// passent par ici. `workspaceId` est celui de la session, jamais d'une entrée. Aucune règle métier dans ce
// fichier : elles sont dans mutations.ts et image.ts. L'appel réseau de l'aperçu n'a jamais lieu dans une de ces
// transactions : l'action l'enchaîne entre deux appels.

export function createItem(
  token: string,
  workspaceId: string,
  input: AddItemInput,
): Promise<WishlistItem> {
  return withUserDb(token, (tx) => addItem(workspaceId, input, tx));
}

/** Modifie un souhait ; rend aussi l'état d'avant (le lien d'avant dit si l'aperçu doit être relancé). */
export function editItem(
  token: string,
  workspaceId: string,
  itemId: string,
  patch: UpdateItemInput,
): Promise<{ before: WishlistItem | null; item: WishlistItem }> {
  return withUserDb(token, async (tx) => {
    const before = await getWishlistItem(workspaceId, itemId, tx);
    const item = await updateItem(workspaceId, itemId, patch, tx);
    return { before, item };
  });
}

/** Pose l'image d'un aperçu (réservé à l'action d'aperçu) : voir setItemImage. */
export function attachImage(
  token: string,
  workspaceId: string,
  itemId: string,
  imageUrl: string,
  forUrl: string,
): Promise<{ applied: boolean }> {
  return withUserDb(token, (tx) =>
    setItemImage(workspaceId, itemId, imageUrl, forUrl, tx),
  );
}

export function markItemPurchased(
  token: string,
  workspaceId: string,
  itemId: string,
  purchased: boolean,
): Promise<WishlistItem> {
  return withUserDb(token, (tx) =>
    setItemPurchased(workspaceId, itemId, purchased, tx),
  );
}

export function deleteItem(
  token: string,
  workspaceId: string,
  itemId: string,
): Promise<void> {
  return withUserDb(token, (tx) => removeItem(workspaceId, itemId, tx));
}
