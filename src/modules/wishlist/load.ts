// Défense en plus : accès base, jamais dans un bundle client.
import "server-only";

import { withUserDb } from "@/db/client";
import { type Category, listCategoriesOf } from "@/modules/categories/queries";

import {
  countUnpurchased,
  listWishlistItems,
  type WishlistItem,
} from "./queries";

export type WishlistScreen = {
  open: WishlistItem[];
  purchased: WishlistItem[];
  categories: Category[];
};

/**
 * Souhaits et catégories du workspace de la session, lus dans une seule transaction avec son jeton (RLS active)
 * et filtrés sur `workspaceId` (double verrou, ADR-002). Point d'entrée de la page (src/app n'accède pas à la
 * base). N'écrit rien : la page pose d'abord le jeu de base (`bootstrapListCategories`, sa propre transaction).
 */
export function loadWishlist(
  token: string,
  workspaceId: string,
): Promise<WishlistScreen> {
  return withUserDb(token, async (tx) => {
    const items = await listWishlistItems(workspaceId, tx);
    const categories = await listCategoriesOf(workspaceId, "wishlist", tx);
    return { ...items, categories };
  });
}

/** Nombre de souhaits non achetés pour la tuile du tableau de bord (même contrat que `loadWishlist`). */
export function loadWishlistCount(
  token: string,
  workspaceId: string,
): Promise<number> {
  return withUserDb(token, (tx) => countUnpurchased(workspaceId, tx));
}
