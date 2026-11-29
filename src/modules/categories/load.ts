// Défense en plus : accès base, jamais dans un bundle client.
import "server-only";

import { withUserDb } from "@/db/client";

import type { CategoryKind } from "./base";
import { ensureBaseCategories } from "./mutations";

/**
 * Pose le jeu de base de la liste (idempotent, sans effet si le jeu existe) dans sa propre transaction
 * d'écriture, avec le jeton de la session. Les pages `/lists/wishlist` et `/lists/bucket` l'appellent AVANT de
 * lister les catégories : la lecture du registre (`<kind>.listCategories`) n'écrit rien et rend une liste vide
 * sur un workspace neuf. `workspaceId` est celui de la session (src/app n'accède pas à la base).
 */
export function bootstrapListCategories(
  token: string,
  workspaceId: string,
  kind: CategoryKind,
): Promise<void> {
  return withUserDb(token, (tx) => ensureBaseCategories(workspaceId, kind, tx));
}
