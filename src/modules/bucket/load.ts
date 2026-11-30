// Défense en plus : accès base, jamais dans un bundle client.
import "server-only";

import { withUserDb } from "@/db/client";
import { type Category, listCategoriesOf } from "@/modules/categories/queries";

import { type BucketItem, listBucketItems } from "./queries";

export type BucketScreen = {
  open: BucketItem[];
  done: BucketItem[];
  categories: Category[];
};

/**
 * Éléments et catégories du workspace de la session, lus dans une seule transaction avec son jeton (RLS active)
 * et filtrés sur `workspaceId` (double verrou, ADR-002). Point d'entrée de la page (src/app n'accède pas à la
 * base). N'écrit rien : la page pose d'abord le jeu de base (`bootstrapListCategories`, sa propre transaction).
 */
export function loadBucket(
  token: string,
  workspaceId: string,
): Promise<BucketScreen> {
  return withUserDb(token, async (tx) => {
    const items = await listBucketItems(workspaceId, tx);
    const categories = await listCategoriesOf(workspaceId, "bucket", tx);
    return { ...items, categories };
  });
}
