import { and, eq } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { wishlistItems } from "@/db/schema/lists";

import { parseItemId, parseWorkspace, WishlistError } from "./errors";
import { parseLink } from "./schemas";

// RÉSERVÉ à l'aperçu de lien (tâches 41-42, après son contrôle SSRF) : seule écriture de image_url. Aucun
// schéma public ni action du registre ne l'expose (verrou : architecture.test.ts). L'URL reçue est revérifiée
// (https, 2048, sans identifiants) avant d'être stockée ; null efface l'image.

/** Pose (ou efface, avec null) l'image d'aperçu d'un souhait du workspace. */
export async function setItemImage(
  workspaceId: string,
  itemId: string,
  imageUrl: string | null,
  tx: UserTx,
): Promise<void> {
  const workspace = parseWorkspace(workspaceId);
  const id = parseItemId(itemId);
  const image = imageUrl === null ? null : parseLink(imageUrl);

  const rows = await tx
    .update(wishlistItems)
    .set({ imageUrl: image })
    .where(
      and(eq(wishlistItems.workspaceId, workspace), eq(wishlistItems.id, id)),
    )
    .returning({ id: wishlistItems.id });
  if (rows.length === 0) throw new WishlistError("item_not_found");
}
