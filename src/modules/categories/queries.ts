import { and, asc, eq } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { listCategories } from "@/db/schema/lists";

import { type CategoryKind, OTHER_KEY } from "./base";
import { parseCategoryId, parseKind, parseWorkspace } from "./errors";

// Lectures du module categories (ADR-004). workspaceId en premier, transaction de withUserDb en dernier,
// filtre explicite sur workspaceId en plus de la RLS (ADR-002). Une lecture n'écrit rien : les catégories de
// base sont posées par ensureBaseCategories (mutations.ts), à appeler avant tout ajout.

export type Category = {
  id: string;
  kind: CategoryKind;
  /** Clé de base (traduite) ; null pour une catégorie d'Antoine. */
  key: string | null;
  /** Nom saisi ; null tant qu'une catégorie de base n'est pas renommée. */
  name: string | null;
  position: number;
};

/** Catégories d'une liste du workspace, par position puis id (ordre stable). */
export async function listCategoriesOf(
  workspaceId: string,
  kind: CategoryKind,
  tx: UserTx,
): Promise<Category[]> {
  const workspace = parseWorkspace(workspaceId);
  const k = parseKind(kind);
  const rows = await tx
    .select({
      id: listCategories.id,
      kind: listCategories.kind,
      key: listCategories.key,
      name: listCategories.name,
      position: listCategories.position,
    })
    .from(listCategories)
    .where(
      and(
        eq(listCategories.workspaceId, workspace),
        eq(listCategories.kind, k),
      ),
    )
    .orderBy(asc(listCategories.position), asc(listCategories.id));
  return rows.map((r) => ({ ...r, kind: r.kind as CategoryKind }));
}

/** Une catégorie du workspace, ou null (autre workspace, autre liste ou inconnue). */
export async function getCategory(
  workspaceId: string,
  kind: CategoryKind,
  id: string,
  tx: UserTx,
): Promise<Category | null> {
  const workspace = parseWorkspace(workspaceId);
  const k = parseKind(kind);
  const categoryId = parseCategoryId(id);
  const [row] = await tx
    .select({
      id: listCategories.id,
      kind: listCategories.kind,
      key: listCategories.key,
      name: listCategories.name,
      position: listCategories.position,
    })
    .from(listCategories)
    .where(
      and(
        eq(listCategories.workspaceId, workspace),
        eq(listCategories.kind, k),
        eq(listCategories.id, categoryId),
      ),
    );
  return row ? { ...row, kind: row.kind as CategoryKind } : null;
}

/** Id de « Autre » (clé `other`) de la liste du workspace, ou null si elle manque (ensureBaseCategories la rétablit). */
export async function getOtherCategoryId(
  workspaceId: string,
  kind: CategoryKind,
  tx: UserTx,
): Promise<string | null> {
  const workspace = parseWorkspace(workspaceId);
  const k = parseKind(kind);
  const [row] = await tx
    .select({ id: listCategories.id })
    .from(listCategories)
    .where(
      and(
        eq(listCategories.workspaceId, workspace),
        eq(listCategories.kind, k),
        eq(listCategories.key, OTHER_KEY),
      ),
    );
  return row?.id ?? null;
}
