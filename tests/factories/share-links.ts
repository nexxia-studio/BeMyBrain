import { createHash, randomBytes, randomUUID } from "node:crypto";

import { Pool } from "@neondatabase/serverless";

import type { CoreFixture } from "./core";

// Liens de partage des tests d'isolation (drizzle/0012). Insérés avec le rôle propriétaire (DATABASE_TEST_URL),
// donc après insertShoppingFixture (clé étrangère vers shopping_lists) ; supprimés AVANT deleteShoppingFixture.
// Les jetons sont fabriqués par le test (aucun vrai jeton) ; seul leur sha256 hex entre en base.

/** sha256 hex d'un jeton, la forme exigée par le CHECK de token_hash. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export type ShareLinkFixture = {
  /** lien actif de la liste de A */
  linkA: string;
  /** lien déjà révoqué de la liste de A (n'occupe pas l'index du lien actif) */
  revokedLinkA: string;
  /** lien actif de la liste de B */
  linkB: string;
  /** hachages des trois liens, pour les contrôles d'unicité */
  hashA: string;
  hashRevokedA: string;
  hashB: string;
};

export function newShareLinkFixture(): ShareLinkFixture {
  return {
    linkA: randomUUID(),
    revokedLinkA: randomUUID(),
    linkB: randomUUID(),
    hashA: hashToken(newToken()),
    hashRevokedA: hashToken(newToken()),
    hashB: hashToken(newToken()),
  };
}

export async function insertShareLinkFixture(
  owner: Pool,
  core: CoreFixture,
  listA: string,
  listB: string,
  l: ShareLinkFixture,
): Promise<void> {
  await owner.query(
    `insert into shopping_share_links (id, workspace_id, list_id, token_hash, token_ciphertext, created_by_user_id, revoked_at) values
       ($1, $2, $3, $4, 'v1.test', $5, null),
       ($6, $2, $3, $7, null, $5, now()),
       ($8, $9, $10, $11, null, $12, null)`,
    [
      l.linkA,
      core.workspaceA,
      listA,
      l.hashA,
      core.userA,
      l.revokedLinkA,
      l.hashRevokedA,
      l.linkB,
      core.workspaceB,
      listB,
      l.hashB,
      core.userB,
    ],
  );
}

export async function deleteShareLinkFixture(
  owner: Pool,
  core: CoreFixture,
): Promise<void> {
  await owner.query(
    "delete from shopping_share_links where workspace_id = any($1)",
    [[core.workspaceA, core.workspaceB]],
  );
}
