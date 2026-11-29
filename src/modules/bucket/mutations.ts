import { and, eq, sql } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { bucketItems, listCategories } from "@/db/schema/lists";
import { OTHER_KEY } from "@/modules/categories/base";
import { pgCodeOf } from "@/modules/categories/errors";
import { ensureBaseCategories } from "@/modules/categories/mutations";
import { getCategory } from "@/modules/categories/queries";

import { BucketError, parseItemId, parseWorkspace } from "./errors";
import type { BucketItem } from "./order";
import { getBucketItem } from "./queries";
import {
  type AddItemInput,
  parseAddInput,
  parseUpdateInput,
  type UpdateItemInput,
} from "./schemas";

// Écritures du module bucket (ADR-002) : workspaceId en premier (celui de la session, jamais d'un paramètre
// utilisateur), transaction de withUserDb en dernier, filtre explicite sur workspaceId en plus de la RLS.
// INSERT en SQL écrit : app_backend n'a le droit INSERT que sur certaines colonnes (GRANT par colonne), et
// Drizzle émettrait `default` pour les colonnes omises. `kind` n'est jamais posé : défaut de colonne figé.

/** Catégorie « Autre » de la bucket list du workspace (rétablie par ensureBaseCategories si elle manquait). */
async function otherCategoryId(workspace: string, tx: UserTx): Promise<string> {
  const [other] = await tx
    .select({ id: listCategories.id })
    .from(listCategories)
    .where(
      and(
        eq(listCategories.workspaceId, workspace),
        eq(listCategories.kind, "bucket"),
        eq(listCategories.key, OTHER_KEY),
      ),
    );
  if (!other) throw new BucketError("category_not_found");
  return other.id;
}

/** Catégorie de la bucket list de CE workspace, sinon category_not_found (autre workspace ou autre liste). */
async function requireCategory(
  workspace: string,
  categoryId: string,
  tx: UserTx,
): Promise<void> {
  if (!(await getCategory(workspace, "bucket", categoryId, tx))) {
    throw new BucketError("category_not_found");
  }
}

/** 23503 (catégorie supprimée entre la vérification et l'écriture) → erreur claire, sans donnée. */
function translateFk(error: unknown): never {
  if (pgCodeOf(error) === "23503") throw new BucketError("category_not_found");
  throw error;
}

/**
 * Ajoute un élément. Le jeu de base est posé avant (category_id est NOT NULL) ; sans catégorie, « Autre ».
 * Une catégorie d'un autre workspace ou de la wishlist est refusée (category_not_found).
 */
export async function addItem(
  workspaceId: string,
  input: AddItemInput,
  tx: UserTx,
): Promise<BucketItem> {
  const workspace = parseWorkspace(workspaceId);
  const { title, categoryId, dueOn } = parseAddInput(input);

  await ensureBaseCategories(workspace, "bucket", tx);
  let category: string;
  if (categoryId === undefined) {
    category = await otherCategoryId(workspace, tx);
  } else {
    await requireCategory(workspace, categoryId, tx);
    category = categoryId;
  }

  try {
    const result = await tx.execute<{ id: string }>(sql`
      insert into ${bucketItems} (workspace_id, title, category_id, due_on)
      values (${workspace}::uuid, ${title}::text, ${category}::uuid, ${dueOn ?? null}::date)
      returning id`);
    const created = await getBucketItem(workspace, result.rows[0]!.id, tx);
    if (!created) throw new BucketError("item_not_found");
    return created;
  } catch (error) {
    return translateFk(error);
  }
}

/** Modifie titre, catégorie et/ou date (`dueOn: null` efface la date). Champs connus seulement. */
export async function updateItem(
  workspaceId: string,
  itemId: string,
  input: UpdateItemInput,
  tx: UserTx,
): Promise<BucketItem> {
  const workspace = parseWorkspace(workspaceId);
  const id = parseItemId(itemId);
  const patch = parseUpdateInput(input);

  if (patch.categoryId !== undefined) {
    await requireCategory(workspace, patch.categoryId, tx);
  }
  try {
    const rows = await tx
      .update(bucketItems)
      .set(patch)
      .where(
        and(eq(bucketItems.workspaceId, workspace), eq(bucketItems.id, id)),
      )
      .returning({ id: bucketItems.id });
    if (rows.length === 0) throw new BucketError("item_not_found");
  } catch (error) {
    return translateFk(error);
  }
  const updated = await getBucketItem(workspace, id, tx);
  if (!updated) throw new BucketError("item_not_found");
  return updated;
}

/**
 * Coche (done_at = maintenant, conservé si déjà fait : idempotent) ou décoche (done_at = NULL). L'élément
 * coché passe dans les faits, décocher le remet parmi les non faits.
 */
export async function setItemDone(
  workspaceId: string,
  itemId: string,
  done: boolean,
  tx: UserTx,
): Promise<BucketItem> {
  const workspace = parseWorkspace(workspaceId);
  const id = parseItemId(itemId);
  if (typeof done !== "boolean") throw new BucketError("invalid_params");

  const rows = await tx
    .update(bucketItems)
    .set({
      doneAt: done ? sql`coalesce(${bucketItems.doneAt}, now())` : null,
    })
    .where(and(eq(bucketItems.workspaceId, workspace), eq(bucketItems.id, id)))
    .returning({ id: bucketItems.id });
  if (rows.length === 0) throw new BucketError("item_not_found");
  const item = await getBucketItem(workspace, id, tx);
  if (!item) throw new BucketError("item_not_found");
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
    .delete(bucketItems)
    .where(and(eq(bucketItems.workspaceId, workspace), eq(bucketItems.id, id)))
    .returning({ id: bucketItems.id });
  if (rows.length === 0) throw new BucketError("item_not_found");
}
