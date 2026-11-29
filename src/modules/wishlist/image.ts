import { and, eq } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { wishlistItems } from "@/db/schema/lists";

import { parseItemId, parseWorkspace, WishlistError } from "./errors";
import { checkImageUrl } from "./image-url";
import { parseLink } from "./schemas";

// RÉSERVÉ à l'aperçu de lien (tâches 41-42, après son contrôle SSRF) : seule écriture de image_url. Aucun
// schéma public ni action du registre ne l'expose (verrou : architecture.test.ts). L'URL d'image reçue est
// revérifiée (https, 2048, sans identifiants) avant d'être stockée ; null efface l'image.

/**
 * Pose (ou efface, avec null) l'image d'aperçu d'un souhait du workspace, à condition que son lien soit
 * toujours `forUrl` (le lien canonique dont l'aperçu vient). Un aperçu lent ne doit ni poser l'image de A
 * sur un souhait passé au lien B, ni laisser une image sur un souhait dont le lien a été effacé : lien
 * changé → rien n'est écrit, `{ applied: false }`, sans erreur. Souhait inexistant ou d'un autre workspace →
 * item_not_found.
 */
export async function setItemImage(
  workspaceId: string,
  itemId: string,
  imageUrl: string | null,
  forUrl: string,
  tx: UserTx,
): Promise<{ applied: boolean }> {
  const workspace = parseWorkspace(workspaceId);
  const id = parseItemId(itemId);
  const image = imageUrl === null ? null : checkImageUrl(imageUrl);
  if (imageUrl !== null && image === null)
    throw new WishlistError("invalid_url");
  const link = parseLink(forUrl);

  const rows = await tx
    .update(wishlistItems)
    .set({ imageUrl: image })
    .where(
      and(
        eq(wishlistItems.workspaceId, workspace),
        eq(wishlistItems.id, id),
        eq(wishlistItems.url, link),
      ),
    )
    .returning({ id: wishlistItems.id });
  if (rows.length > 0) return { applied: true };

  // Aucune ligne : le souhait n'existe pas (ou pas ici), ou son lien a changé depuis l'aperçu.
  const existing = await tx
    .select({ id: wishlistItems.id })
    .from(wishlistItems)
    .where(
      and(eq(wishlistItems.workspaceId, workspace), eq(wishlistItems.id, id)),
    );
  if (existing.length === 0) throw new WishlistError("item_not_found");
  return { applied: false };
}
