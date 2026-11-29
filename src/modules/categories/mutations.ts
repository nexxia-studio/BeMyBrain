import { and, eq, sql } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { bucketItems, listCategories, wishlistItems } from "@/db/schema/lists";

import { BASE_CATEGORY_KEYS, type CategoryKind, OTHER_KEY } from "./base";
import {
  CategoriesError,
  parseCategoryId,
  parseKind,
  parseWorkspace,
  pgCodeOf,
} from "./errors";
import { type Category, getCategory } from "./queries";
import { parseSaveCategoryInput, type SaveCategoryInput } from "./schemas";

// Écritures du module categories (ADR-002) : workspaceId en premier, transaction de withUserDb en dernier,
// filtre explicite sur workspaceId en plus de la RLS. INSERT en SQL écrit : app_backend n'a le droit INSERT
// que sur certaines colonnes (GRANT par colonne), et Drizzle émettrait `default` pour les colonnes omises.
// `key` n'est écrite que par ensureBaseCategories, depuis base.ts : jamais depuis un paramètre.

/**
 * Pose le jeu de base de la liste UNE fois par workspace, et garantit « Autre ». Le jeu complet n'est posé
 * que si le workspace n'a encore aucune catégorie de cette liste : une catégorie de base supprimée par
 * Antoine ne revient donc jamais. Ensuite seule « Autre » (clé `other`, indestructible) est rétablie si elle
 * manque. Idempotent, y compris pour deux appels simultanés : ON CONFLICT (workspace_id, kind, key) DO
 * NOTHING (le second attend le COMMIT du premier, puis ne fait rien ; mêmes lignes dans le même ordre, pas
 * d'interblocage). À appeler avant tout ajout d'élément (`category_id` est NOT NULL).
 */
export async function ensureBaseCategories(
  workspaceId: string,
  kind: CategoryKind,
  tx: UserTx,
): Promise<void> {
  const workspace = parseWorkspace(workspaceId);
  const k = parseKind(kind);
  const rows = BASE_CATEGORY_KEYS[k].map(
    (key, position) => sql`(${key}::text, ${position}::integer)`,
  );
  await tx.execute(sql`
    insert into ${listCategories} (workspace_id, kind, key, position)
    select ${workspace}::uuid, ${k}::text, v.key, v.position
    from (values ${sql.join(rows, sql`, `)}) as v(key, position)
    where not exists (
      select 1 from ${listCategories}
      where workspace_id = ${workspace}::uuid and kind = ${k}::text)
    on conflict (workspace_id, kind, key) do nothing`);
  await tx.execute(sql`
    insert into ${listCategories} (workspace_id, kind, key, position)
    select ${workspace}::uuid, ${k}::text, ${OTHER_KEY}::text, coalesce(max(position), -1) + 1
    from ${listCategories}
    where workspace_id = ${workspace}::uuid and kind = ${k}::text
    on conflict (workspace_id, kind, key) do nothing`);
}

/**
 * Crée une catégorie d'Antoine (sans `id` : `name` posé, `key` NULL, en dernière position) ou renomme
 * (avec `id`). `name: null` rend une catégorie de base à sa traduction ; refusé pour une catégorie sans clé
 * (label_required, aussi traduit depuis le CHECK 23514). Renommée, une catégorie de base est figée dans la
 * langue saisie. Champs d'entrée connus seulement (id, kind, name).
 */
export async function saveCategory(
  workspaceId: string,
  input: SaveCategoryInput,
  tx: UserTx,
): Promise<Category> {
  const workspace = parseWorkspace(workspaceId);
  const { id, kind, name } = parseSaveCategoryInput(input);

  if (id === undefined) {
    // Jeu de base posé avant la première création : sinon il arriverait après elle, avec une position en doublon.
    await ensureBaseCategories(workspace, kind, tx);
    const result = await tx.execute<{
      id: string;
      kind: string;
      key: string | null;
      name: string | null;
      position: number;
    }>(sql`
      insert into ${listCategories} (workspace_id, kind, name, position)
      select ${workspace}::uuid, ${kind}::text, ${name}::text, coalesce(max(position), -1) + 1
      from ${listCategories}
      where workspace_id = ${workspace}::uuid and kind = ${kind}::text
      returning id, kind, key, name, position`);
    const row = result.rows[0]!;
    return { ...row, kind };
  }

  const existing = await getCategory(workspace, kind, id, tx);
  if (!existing) throw new CategoriesError("category_not_found");
  if (name === null && existing.key === null) {
    throw new CategoriesError("label_required");
  }
  try {
    const [row] = await tx
      .update(listCategories)
      .set({ name })
      .where(
        and(
          eq(listCategories.workspaceId, workspace),
          eq(listCategories.kind, kind),
          eq(listCategories.id, id),
        ),
      )
      .returning({ name: listCategories.name });
    if (!row) throw new CategoriesError("category_not_found");
    return { ...existing, name: row.name };
  } catch (error) {
    if (pgCodeOf(error) === "23514")
      throw new CategoriesError("label_required");
    throw error;
  }
}

/**
 * Supprime une catégorie : ses éléments passent dans « Autre » (clé `other`, même workspace, même liste)
 * puis elle est supprimée, dans la transaction de l'appelant (tout ou rien). « Autre » ne se supprime pas
 * (other_protected ; la policy DELETE de 0016 le refuse aussi en base). Un élément ajouté entre le
 * reclassement et la suppression (23503) → category_in_use, rien n'est supprimé : réessayer.
 */
export async function removeCategory(
  workspaceId: string,
  kind: CategoryKind,
  categoryId: string,
  tx: UserTx,
): Promise<void> {
  const workspace = parseWorkspace(workspaceId);
  const k = parseKind(kind);
  const id = parseCategoryId(categoryId);

  const category = await getCategory(workspace, k, id, tx);
  if (!category) throw new CategoriesError("category_not_found");
  if (category.key === OTHER_KEY) throw new CategoriesError("other_protected");

  // « Autre » existe toujours avant de reclasser (rétablie seule si elle manque : aucune autre catégorie
  // de base supprimée ne revient).
  await ensureBaseCategories(workspace, k, tx);
  const [other] = await tx
    .select({ id: listCategories.id })
    .from(listCategories)
    .where(
      and(
        eq(listCategories.workspaceId, workspace),
        eq(listCategories.kind, k),
        eq(listCategories.key, OTHER_KEY),
      ),
    );
  if (!other) throw new CategoriesError("category_not_found");

  try {
    if (k === "wishlist") {
      await tx
        .update(wishlistItems)
        .set({ categoryId: other.id })
        .where(
          and(
            eq(wishlistItems.workspaceId, workspace),
            eq(wishlistItems.categoryId, id),
          ),
        );
    } else {
      await tx
        .update(bucketItems)
        .set({ categoryId: other.id })
        .where(
          and(
            eq(bucketItems.workspaceId, workspace),
            eq(bucketItems.categoryId, id),
          ),
        );
    }
    const deleted = await tx
      .delete(listCategories)
      .where(
        and(
          eq(listCategories.workspaceId, workspace),
          eq(listCategories.kind, k),
          eq(listCategories.id, id),
        ),
      )
      .returning({ id: listCategories.id });
    // RLS : un DELETE refusé par la policy ne lève pas, il ne supprime rien.
    if (deleted.length === 0) throw new CategoriesError("category_not_found");
  } catch (error) {
    if (pgCodeOf(error) === "23503")
      throw new CategoriesError("category_in_use");
    throw error;
  }
}
