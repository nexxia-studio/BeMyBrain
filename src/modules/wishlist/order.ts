// Tri de la wishlist (logique pure, sans base) : non achetés par priorité (high, medium, someday), puis le
// plus récemment créé ; achetés à part, le plus récemment acheté d'abord. Égalités départagées par id.

import type { Priority } from "./schemas";

export type WishlistItem = {
  id: string;
  title: string;
  url: string | null;
  imageUrl: string | null;
  /** Texte libre nettoyé (60 caractères au plus), ou null. */
  brand: string | null;
  /** Centimes entiers, formatés à l'affichage seulement. */
  priceCents: number | null;
  priority: Priority;
  categoryId: string;
  purchasedAt: Date | null;
  createdAt: Date;
};

const RANK: Record<Priority, number> = { high: 0, medium: 1, someday: 2 };

// Les uuid sont comparés en minuscules (même piège que relationLine du module tasks).
const byId = (a: WishlistItem, b: WishlistItem) => {
  const x = a.id.toLowerCase();
  const y = b.id.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};
const byRecentCreation = (a: WishlistItem, b: WishlistItem) =>
  b.createdAt.getTime() - a.createdAt.getTime() || byId(a, b);

export function splitAndSort(items: readonly WishlistItem[]): {
  open: WishlistItem[];
  purchased: WishlistItem[];
} {
  const open = items
    .filter((i) => i.purchasedAt === null)
    .sort(
      (a, b) => RANK[a.priority] - RANK[b.priority] || byRecentCreation(a, b),
    );
  const purchased = items
    .filter((i) => i.purchasedAt !== null)
    .sort(
      (a, b) =>
        b.purchasedAt!.getTime() - a.purchasedAt!.getTime() ||
        byRecentCreation(a, b),
    );
  return { open, purchased };
}
