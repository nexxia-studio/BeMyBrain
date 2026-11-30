import { withUserDb } from "@/db/client";

import { setItemImage } from "./image";

// Seule écriture qui ne passe pas par le registre d'actions (ADR-009) : la pose de l'image d'un aperçu de
// lien. Elle suit l'appel réseau de l'aperçu, qui a lieu hors transaction ; elle n'est donc pas une action
// du registre (aucun canal assistant, aucun paramètre `imageUrl`). Appelée par la seule Server Action de
// l'écran Wishlist (src/app/(app)/lists/wishlist/actions.ts, verrou : architecture.test.ts), qui n'a pas le
// droit d'importer @/db/client (ADR-002). `workspaceId` est celui de la session, jamais d'une entrée.

/** Pose l'image d'un aperçu (réservé à l'action de l'écran) : une transaction courte, voir setItemImage. */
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
