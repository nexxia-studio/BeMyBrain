import { and, eq, sql } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { wishlistItems } from "@/db/schema/lists";
import { pgCodeOf } from "@/modules/categories/errors";
import { ensureBaseCategories } from "@/modules/categories/mutations";
import { getCategory, getOtherCategoryId } from "@/modules/categories/queries";

import { parseItemId, parseWorkspace, WishlistError } from "./errors";
import type { WishlistItem } from "./order";
import { getWishlistItem } from "./queries";
import {
  type AddItemInput,
  parseAddInput,
  parseUpdateInput,
  type UpdateItemInput,
} from "./schemas";

// Écritures du module wishlist (ADR-002) : workspaceId en premier (celui de la session, jamais d'un
// paramètre utilisateur), transaction de withUserDb en dernier, filtre explicite sur workspaceId en plus de
// la RLS. INSERT en SQL écrit : app_backend n'a le droit INSERT que sur certaines colonnes (GRANT par
// colonne), et Drizzle émettrait `default` pour les colonnes omises. `kind` n'est jamais posé (défaut de
// colonne figé) ; `image_url` et `purchased_at` non plus à l'ajout (image.ts, setItemPurchased).

/** Catégorie de la wishlist de CE workspace, sinon category_not_found (autre workspace ou autre liste). */
async function requireCategory(
  workspace: string,
  categoryId: string,
  tx: UserTx,
): Promise<void> {
  if (!(await getCategory(workspace, "wishlist", categoryId, tx))) {
    throw new WishlistError("category_not_found");
  }
}

/** 23503 (catégorie supprimée entre la vérification et l'écriture) → erreur claire, sans donnée. */
function translateFk(error: unknown): never {
  if (pgCodeOf(error) === "23503")
    throw new WishlistError("category_not_found");
  throw error;
}

/**
 * Ajoute un souhait. Le jeu de base est posé avant (category_id est NOT NULL) ; sans catégorie, « Autre » ;
 * sans priorité, medium. Une catégorie d'un autre workspace ou de la bucket list est refusée.
 */
export async function addItem(
  workspaceId: string,
  input: AddItemInput,
  tx: UserTx,
): Promise<WishlistItem> {
  const workspace = parseWorkspace(workspaceId);
  const { title, url, priceCents, priority, categoryId, brand } =
    parseAddInput(input);

  await ensureBaseCategories(workspace, "wishlist", tx);
  let category: string;
  if (categoryId === undefined) {
    const other = await getOtherCategoryId(workspace, "wishlist", tx);
    if (!other) throw new WishlistError("category_not_found");
    category = other;
  } else {
    await requireCategory(workspace, categoryId, tx);
    category = categoryId;
  }

  try {
    const result = await tx.execute<{ id: string }>(sql`
      insert into ${wishlistItems} (workspace_id, title, url, price_cents, priority, category_id, brand)
      values (${workspace}::uuid, ${title}::text, ${url ?? null}::text, ${priceCents ?? null}::integer, ${priority ?? "medium"}::text, ${category}::uuid, ${brand ?? null}::text)
      returning id`);
    const created = await getWishlistItem(workspace, result.rows[0]!.id, tx);
    if (!created) throw new WishlistError("item_not_found");
    return created;
  } catch (error) {
    return translateFk(error);
  }
}

/**
 * Modifie titre, lien, prix, priorité et/ou catégorie (`url` ou `price` à null efface). Changer de lien
 * efface l'image d'aperçu de l'ancien lien (l'aperçu du nouveau la reposera) ; renvoyer le même lien la garde.
 */
export async function updateItem(
  workspaceId: string,
  itemId: string,
  input: UpdateItemInput,
  tx: UserTx,
): Promise<WishlistItem> {
  const workspace = parseWorkspace(workspaceId);
  const id = parseItemId(itemId);
  const patch = parseUpdateInput(input);

  if (patch.categoryId !== undefined) {
    await requireCategory(workspace, patch.categoryId, tx);
  }
  try {
    const rows = await tx
      .update(wishlistItems)
      .set({
        ...patch,
        ...(patch.url !== undefined && {
          imageUrl: sql`case when ${wishlistItems.url} is not distinct from ${patch.url}::text then ${wishlistItems.imageUrl} else null end`,
        }),
      })
      .where(
        and(eq(wishlistItems.workspaceId, workspace), eq(wishlistItems.id, id)),
      )
      .returning({ id: wishlistItems.id });
    if (rows.length === 0) throw new WishlistError("item_not_found");
  } catch (error) {
    return translateFk(error);
  }
  const updated = await getWishlistItem(workspace, id, tx);
  if (!updated) throw new WishlistError("item_not_found");
  return updated;
}

/**
 * Marque acheté (purchased_at = maintenant, conservé si déjà acheté : idempotent) ou non acheté
 * (purchased_at = NULL). Acheté passe dans la section achetée, décocher le remet parmi les envies.
 */
export async function setItemPurchased(
  workspaceId: string,
  itemId: string,
  purchased: boolean,
  tx: UserTx,
): Promise<WishlistItem> {
  const workspace = parseWorkspace(workspaceId);
  const id = parseItemId(itemId);
  if (typeof purchased !== "boolean") throw new WishlistError("invalid_params");

  const rows = await tx
    .update(wishlistItems)
    .set({
      purchasedAt: purchased
        ? sql`coalesce(${wishlistItems.purchasedAt}, now())`
        : null,
    })
    .where(
      and(eq(wishlistItems.workspaceId, workspace), eq(wishlistItems.id, id)),
    )
    .returning({ id: wishlistItems.id });
  if (rows.length === 0) throw new WishlistError("item_not_found");
  const item = await getWishlistItem(workspace, id, tx);
  if (!item) throw new WishlistError("item_not_found");
  return item;
}

export async function removeItem(
  workspaceId: string,
  itemId: string,
  tx: UserTx,
): Promise<void> {
  const workspace = parseWorkspace(workspaceId);
  const id = parseItemId(itemId);
  const rows = await tx
    .delete(wishlistItems)
    .where(
      and(eq(wishlistItems.workspaceId, workspace), eq(wishlistItems.id, id)),
    )
    .returning({ id: wishlistItems.id });
  if (rows.length === 0) throw new WishlistError("item_not_found");
}
