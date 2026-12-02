import { and, asc, eq, sql } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { taskCategories } from "@/db/schema/clients";
import { cleanText } from "@/modules/core/clean-text";

import { TaskError } from "./errors";
import {
  categoryColumns,
  getCategoryContext,
  getTaskCategory,
  getTaskCategoryByName,
  parseCategoryWorkspace,
  toCategory,
  type TaskCategory,
} from "./queries";
import {
  CATEGORY_NAME_MAX,
  categoryIdSchema,
  moveTaskCategoryInputSchema,
  type MoveTaskCategoryInput,
  parseTaskInput,
  saveTaskCategoryInputSchema,
  type SaveTaskCategoryInput,
} from "./schemas";

// Écritures des catégories de tâches (ADR-002) : workspaceId en premier, transaction de withUserDb en dernier,
// filtre explicite sur workspaceId en plus de la RLS. Aucun nom de catégorie dans une erreur ni un journal : une
// 23505 sur l'unique `name_key` porte la clé dans son `detail`, elle est traduite en `category_name_taken` sans
// que l'erreur brute soit propagée. Le nom est vérifié AVANT l'écriture (une erreur SQL abandonnerait la
// transaction) ; le 23505 qui reste possible donne le même code, sans détail d'archivage.
// Une catégorie n'existe que dans un espace Pro en tranche 1 (décision Q2) : `category_private_context`.

const SQLSTATE = /^[0-9A-Z]{5}$/;

/** SQLSTATE d'une erreur du pilote ou de sa cause (Drizzle enveloppe l'erreur) ; src/db n'est pas importable ici. */
export function pgCodeOf(error: unknown): string | undefined {
  for (const candidate of [
    error,
    (error as { cause?: unknown } | null)?.cause,
  ]) {
    const code = (candidate as { code?: unknown } | null)?.code;
    if (typeof code === "string" && SQLSTATE.test(code)) return code;
  }
  return undefined;
}

// Verrous (écritures seulement : ils vivent ici, queries.ts reste la surface de lecture, ADR-004).

/** Catégorie lue avec un verrou de ligne (`update` avant de la modifier) ; null si absente. */
export async function lockTaskCategory(
  workspaceId: string,
  id: string,
  mode: "share" | "update",
  tx: UserTx,
): Promise<TaskCategory | null> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const categoryId = parseTaskInput(categoryIdSchema, id);
  const [row] = await tx
    .select(categoryColumns)
    .from(taskCategories)
    .where(
      and(
        eq(taskCategories.workspaceId, workspace),
        eq(taskCategories.id, categoryId),
      ),
    )
    .for(mode);
  return row ? toCategory(row) : null;
}

/**
 * Verrou d'ordre des catégories d'un espace (verrou consultatif de transaction) : sérialise création,
 * déplacement et liste de départ, que des verrous de ligne ne couvrent pas (une insertion n'est pas une ligne
 * existante). Règle : le prendre avant tout verrou de ligne de `task_categories`.
 */
export async function lockCategoryOrder(
  workspaceId: string,
  contextId: string,
  tx: UserTx,
): Promise<void> {
  const name = `tasks.categories:${parseCategoryWorkspace(workspaceId)}:${parseTaskInput(categoryIdSchema, contextId)}`;
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`,
  );
}

/** Toutes les catégories d'un espace (archivées comprises) verrouillées en `update`, par id croissant (ordre stable). */
export async function lockContextCategories(
  workspaceId: string,
  contextId: string,
  tx: UserTx,
): Promise<TaskCategory[]> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const context = parseTaskInput(categoryIdSchema, contextId);
  const rows = await tx
    .select(categoryColumns)
    .from(taskCategories)
    .where(
      and(
        eq(taskCategories.workspaceId, workspace),
        eq(taskCategories.contextId, context),
      ),
    )
    .orderBy(asc(taskCategories.id))
    .for("update");
  return rows.map(toCategory);
}

/** Nom saisi nettoyé (NFC, espaces réduits, caractères invisibles refusés), 1 à 40 caractères. */
export function cleanCategoryName(name: unknown): string {
  return cleanText(name, {
    max: CATEGORY_NAME_MAX,
    invalid: () => new TaskError("invalid_params"),
    tooLong: () => new TaskError("category_name_too_long"),
  });
}

/** Erreur « nom pris » d'après la catégorie qui le porte (archivée : l'écran propose de la désarchiver). */
function nameTaken(holder: { id: string; archived: boolean }): TaskError {
  return holder.archived
    ? new TaskError("category_name_taken", { archived: true, id: holder.id })
    : new TaskError("category_name_taken", { archived: false });
}

/** Interblocage (40P01) : erreur à code fixe, sans le texte de la base ; aucun réessai automatique. */
async function guardDeadlock<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (pgCodeOf(error) === "40P01") throw new TaskError("category_busy");
    throw error;
  }
}

/**
 * Crée une catégorie (`contextId`, en fin de liste de l'espace) ou la renomme (`id`, archivée comprise ; même
 * nom à la casse et aux accents près permis pour la même catégorie). Une catégorie ne change jamais d'espace :
 * `id` avec `contextId` est refusé.
 */
export async function saveTaskCategory(
  workspaceId: string,
  input: SaveTaskCategoryInput,
  tx: UserTx,
): Promise<TaskCategory> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const parsed = parseTaskInput(saveTaskCategoryInputSchema, input);
  const name = cleanCategoryName(parsed.name);
  if ((parsed.id === undefined) === (parsed.contextId === undefined)) {
    throw new TaskError("invalid_params");
  }
  return guardDeadlock(() =>
    parsed.id !== undefined
      ? rename(workspace, parsed.id, name, tx)
      : create(workspace, parsed.contextId!, name, tx),
  );
}

async function create(
  workspace: string,
  contextId: string,
  name: string,
  tx: UserTx,
): Promise<TaskCategory> {
  const space = await getCategoryContext(workspace, contextId, tx);
  if (!space) throw new TaskError("context_not_found");
  if (space.kind !== "pro") throw new TaskError("category_private_context");

  // Ordre des positions : la fin de liste se calcule sous le verrou de l'espace.
  await lockCategoryOrder(workspace, contextId, tx);
  const taken = await getTaskCategoryByName(workspace, contextId, name, tx);
  if (taken) throw nameTaken(taken);

  try {
    // INSERT écrit en SQL : app_backend n'a le droit INSERT que sur (workspace_id, context_id, name, position).
    const result = await tx.execute<{ id: string; position: number }>(sql`
      insert into ${taskCategories} (workspace_id, context_id, name, position)
      values (
        ${workspace}::uuid, ${contextId}::uuid, ${name}::text,
        (select coalesce(max(position) + 1, 0) from ${taskCategories}
           where workspace_id = ${workspace}::uuid and context_id = ${contextId}::uuid)
      )
      returning id, position`);
    const row = result.rows[0]!;
    return {
      id: row.id,
      contextId,
      name,
      position: Number(row.position),
      archived: false,
    };
  } catch (error) {
    const code = pgCodeOf(error);
    if (code === "23505")
      throw new TaskError("category_name_taken", { archived: false });
    // Espace supprimé entre la lecture et l'écriture (task_categories_context_fk).
    if (code === "23503") throw new TaskError("context_not_found");
    // CHECK (nom, position) : son detail peut porter le nom, jamais propagé.
    if (code === "23514") throw new TaskError("invalid_params");
    throw error;
  }
}

async function rename(
  workspace: string,
  id: string,
  name: string,
  tx: UserTx,
): Promise<TaskCategory> {
  const existing = await lockTaskCategory(workspace, id, "update", tx);
  if (!existing) throw new TaskError("category_not_found");
  const taken = await getTaskCategoryByName(
    workspace,
    existing.contextId,
    name,
    tx,
  );
  if (taken && taken.id !== id) throw nameTaken(taken);

  try {
    const [row] = await tx
      .update(taskCategories)
      .set({ name })
      .where(
        and(
          eq(taskCategories.workspaceId, workspace),
          eq(taskCategories.id, id),
        ),
      )
      .returning({ id: taskCategories.id });
    // RLS : un UPDATE refusé par la policy ne lève pas, il ne modifie rien.
    if (!row) throw new TaskError("category_not_found");
    return { ...existing, name };
  } catch (error) {
    if (pgCodeOf(error) === "23505")
      throw new TaskError("category_name_taken", { archived: false });
    if (pgCodeOf(error) === "23514") throw new TaskError("invalid_params");
    throw error;
  }
}

/**
 * Monte ou descend une catégorie : échange sa position avec celle de la voisine ACTIVE (les archivées ne
 * comptent pas dans l'ordre visible). Sans effet en bout de liste, ou si la catégorie est archivée. Verrous :
 * verrou d'ordre de l'espace, puis les lignes de l'espace par id croissant.
 */
export async function moveTaskCategory(
  workspaceId: string,
  input: MoveTaskCategoryInput,
  tx: UserTx,
): Promise<TaskCategory> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const { id, direction } = parseTaskInput(moveTaskCategoryInputSchema, input);
  return guardDeadlock(async () => {
    // Lecture sans verrou : le verrou d'ordre se prend AVANT tout verrou de ligne (un `share` posé ici
    // bloquerait, contre le verrou d'ordre d'un déplacement concurrent, un interblocage).
    const seen = await getTaskCategory(workspace, id, tx);
    if (!seen) throw new TaskError("category_not_found");
    await lockCategoryOrder(workspace, seen.contextId, tx);
    const all = await lockContextCategories(workspace, seen.contextId, tx);
    const me = all.find((c) => c.id === id);
    if (!me) throw new TaskError("category_not_found");

    const active = all
      .filter((c) => !c.archived)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
    const index = active.findIndex((c) => c.id === id);
    const neighbor = active[direction === "up" ? index - 1 : index + 1];
    if (index === -1 || !neighbor) return me;

    // Aucun UNIQUE sur la position : deux UPDATE successifs suffisent.
    await tx
      .update(taskCategories)
      .set({ position: neighbor.position })
      .where(
        and(
          eq(taskCategories.workspaceId, workspace),
          eq(taskCategories.id, me.id),
        ),
      );
    await tx
      .update(taskCategories)
      .set({ position: me.position })
      .where(
        and(
          eq(taskCategories.workspaceId, workspace),
          eq(taskCategories.id, neighbor.id),
        ),
      );
    return { ...me, position: neighbor.position };
  });
}

async function setArchived(
  workspaceId: string,
  id: string,
  archive: boolean,
  tx: UserTx,
): Promise<TaskCategory> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const categoryId = parseTaskInput(categoryIdSchema, id);
  return guardDeadlock(async () => {
    const category = await lockTaskCategory(
      workspace,
      categoryId,
      "update",
      tx,
    );
    if (!category) throw new TaskError("category_not_found");
    if (category.archived === archive) return category;
    const [row] = await tx
      .update(taskCategories)
      .set({ archivedAt: archive ? sql`now()` : null })
      .where(
        and(
          eq(taskCategories.workspaceId, workspace),
          eq(taskCategories.id, categoryId),
        ),
      )
      .returning({ id: taskCategories.id });
    if (!row) throw new TaskError("category_not_found");
    return { ...category, archived: archive };
  });
}

/** Archive une catégorie (elle reste sur ses tâches). Sans effet si déjà archivée. */
export function archiveTaskCategory(
  workspaceId: string,
  id: string,
  tx: UserTx,
): Promise<TaskCategory> {
  return setArchived(workspaceId, id, true, tx);
}

/** Désarchive une catégorie (elle reprend sa place : la position est conservée). Sans effet si déjà active. */
export function unarchiveTaskCategory(
  workspaceId: string,
  id: string,
  tx: UserTx,
): Promise<TaskCategory> {
  return setArchived(workspaceId, id, false, tx);
}
