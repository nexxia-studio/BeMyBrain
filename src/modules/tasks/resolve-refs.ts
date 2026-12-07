import type { UserTx } from "@/db/client";
import { findClientByName } from "@/modules/clients/queries";
import { matchExactName } from "@/modules/core/name-key";

import { TaskError } from "./errors";
import { findContextByName, getTask, listTaskCategories } from "./queries";
import type { Side } from "@/modules/core/schemas";

// Résolution des noms de client et de catégorie reçus d'une action (assistant, palette, Server Actions), jamais
// des uuid (spec todo-pro, « Registre d'actions »). Nom exact à la casse, aux accents et à la forme compacte
// près, JAMAIS un préfixe. Les erreurs sont des codes fixes : aucun nom reçu n'y figure (règle Sentry).
// Un nom introuvable est une erreur, jamais un filtre ignoré en silence (ce silence est réservé aux filtres
// d'adresse des écrans, qui passent par les identifiants).

/**
 * Valeur de filtre « sans client » ou « sans catégorie » : la chaîne littérale `"none"`, en minuscules, rien
 * d'autre. Limite assumée : un client ou une catégorie nommé « none » ne se filtre pas par son nom.
 */
export const NONE = "none";

export type ResolvedClient = { id: string; contextId: string };
export type ResolvedCategory = { id: string; contextId: string };

/** Client actif par son nom : `client_not_found`, ou `client_archived` (à désarchiver avec clients.unarchive). */
export async function resolveClient(
  workspaceId: string,
  name: string,
  tx: UserTx,
): Promise<ResolvedClient> {
  const client = await findClientByName(workspaceId, name, tx);
  if (!client) throw new TaskError("client_not_found");
  if (client.archived) throw new TaskError("client_archived");
  return { id: client.id, contextId: client.contextId };
}

/**
 * Catégorie active par son nom, dans l'espace `contextId` ; sans espace, dans tous les espaces Pro :
 * `context_required` si plusieurs espaces ont une catégorie de ce nom. `category_not_found`, ou
 * `category_archived` (à désarchiver avec tasks.unarchiveCategory).
 */
export async function resolveCategory(
  workspaceId: string,
  name: string,
  contextId: string | undefined,
  tx: UserTx,
): Promise<ResolvedCategory> {
  const all = await listTaskCategories(
    workspaceId,
    { contextId, includeArchived: true },
    tx,
  );
  const found = matchExactName(name, all);
  if (found.length === 0) throw new TaskError("category_not_found");
  if (
    contextId === undefined &&
    new Set(found.map((c) => c.contextId)).size > 1
  )
    throw new TaskError("context_required");
  // Deux noms qui ne diffèrent que par les espaces ou la ponctuation dans un même espace : ambigu, introuvable.
  if (found.length > 1 && new Set(found.map((c) => c.contextId)).size === 1)
    throw new TaskError("category_not_found");
  const category = found[0]!;
  if (category.archived) throw new TaskError("category_archived");
  return { id: category.id, contextId: category.contextId };
}

/**
 * Filtre `client` d'une lecture : `"none"` tel quel, ou l'identifiant du client nommé. Un client d'un autre
 * espace que `contextId` (filtre d'espace) → `client_context_mismatch`, jamais un filtre ignoré.
 */
export async function resolveClientFilter(
  workspaceId: string,
  name: string,
  contextId: string | undefined,
  tx: UserTx,
): Promise<{ id: string | "none"; contextId: string | undefined }> {
  if (name === NONE) return { id: NONE, contextId: undefined };
  const client = await resolveClient(workspaceId, name, tx);
  if (contextId !== undefined && client.contextId !== contextId)
    throw new TaskError("client_context_mismatch");
  return { id: client.id, contextId: client.contextId };
}

/** Filtre `category` d'une lecture : `"none"` tel quel, ou l'identifiant de la catégorie nommée. */
export async function resolveCategoryFilter(
  workspaceId: string,
  name: string,
  contextId: string | undefined,
  tx: UserTx,
): Promise<string> {
  if (name === NONE) return NONE;
  return (await resolveCategory(workspaceId, name, contextId, tx)).id;
}

/** Filtres `client` et `category` d'une lecture, par nom, en identifiants prêts pour la requête. */
export async function resolveRefFilters(
  workspaceId: string,
  input: { client?: string; category?: string; contextId?: string },
  tx: UserTx,
): Promise<{ clientId?: string; categoryId?: string }> {
  const out: { clientId?: string; categoryId?: string } = {};
  // Le client d'abord : son espace sert de portée à la catégorie quand aucun espace n'est filtré.
  let scope = input.contextId;
  if (input.client !== undefined) {
    const client = await resolveClientFilter(
      workspaceId,
      input.client,
      input.contextId,
      tx,
    );
    out.clientId = client.id;
    scope ??= client.contextId;
  }
  if (input.category !== undefined) {
    out.categoryId = await resolveCategoryFilter(
      workspaceId,
      input.category,
      scope,
      tx,
    );
  }
  return out;
}

/**
 * Espace où chercher la catégorie d'une tâche à créer : celui du client, sinon celui de la parente, sinon
 * l'espace nommé. Sans aucun des trois : `context_required`.
 */
export async function categoryScopeForCreate(
  workspaceId: string,
  input: {
    client?: ResolvedClient;
    parentId?: string;
    context?: string;
    side?: Side;
  },
  tx: UserTx,
): Promise<string> {
  if (input.client) return input.client.contextId;
  if (input.parentId !== undefined) {
    const parent = await getTask(workspaceId, input.parentId, tx);
    if (!parent) throw new TaskError("not_found");
    if (parent.contextId === null) throw new TaskError("context_required");
    return parent.contextId;
  }
  if (input.context !== undefined) {
    const found = await findContextByName(
      workspaceId,
      input.context,
      input.side,
      tx,
    );
    if (!found) throw new TaskError("context_not_found");
    return found.id;
  }
  throw new TaskError("context_required");
}

/**
 * Espace où chercher la catégorie d'une tâche à modifier : celui qu'elle aura après la mise à jour (le client
 * donné, sinon l'espace nommé), sinon son espace actuel. `context: null` (espace retiré) ou tâche sans espace :
 * `context_required`.
 */
export async function categoryScopeForUpdate(
  workspaceId: string,
  input: {
    taskId: string;
    client?: ResolvedClient;
    context?: string | null;
    side?: Side;
  },
  tx: UserTx,
): Promise<string> {
  if (input.client) return input.client.contextId;
  if (input.context === null) throw new TaskError("context_required");
  if (typeof input.context === "string") {
    const found = await findContextByName(
      workspaceId,
      input.context,
      input.side,
      tx,
    );
    if (!found) throw new TaskError("context_not_found");
    return found.id;
  }
  const task = await getTask(workspaceId, input.taskId, tx);
  if (!task) throw new TaskError("not_found");
  if (task.contextId === null) throw new TaskError("context_required");
  return task.contextId;
}
