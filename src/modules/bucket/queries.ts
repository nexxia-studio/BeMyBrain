import { and, eq } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { bucketItems } from "@/db/schema/lists";

import { parseItemId, parseWorkspace } from "./errors";
import { type BucketItem, splitAndSort } from "./order";

// Lectures du module bucket (ADR-004). workspaceId en premier, transaction de withUserDb en dernier, filtre
// explicite sur workspaceId en plus de la RLS (ADR-002). Une lecture n'écrit rien : les catégories de base
// sont posées par ensureBaseCategories, appelé par addItem.

export type { BucketItem } from "./order";

const columns = {
  id: bucketItems.id,
  title: bucketItems.title,
  categoryId: bucketItems.categoryId,
  dueOn: bucketItems.dueOn,
  doneAt: bucketItems.doneAt,
  createdAt: bucketItems.createdAt,
};

/** Éléments du workspace : non faits (date croissante, sans date en dernier) et faits (à part). */
export async function listBucketItems(
  workspaceId: string,
  tx: UserTx,
): Promise<{ open: BucketItem[]; done: BucketItem[] }> {
  const workspace = parseWorkspace(workspaceId);
  const rows = await tx
    .select(columns)
    .from(bucketItems)
    .where(eq(bucketItems.workspaceId, workspace));
  return splitAndSort(rows);
}

/** Un élément du workspace, ou null (autre workspace ou inconnu). */
export async function getBucketItem(
  workspaceId: string,
  id: string,
  tx: UserTx,
): Promise<BucketItem | null> {
  const workspace = parseWorkspace(workspaceId);
  const itemId = parseItemId(id);
  const [row] = await tx
    .select(columns)
    .from(bucketItems)
    .where(
      and(eq(bucketItems.workspaceId, workspace), eq(bucketItems.id, itemId)),
    );
  return row ?? null;
}
