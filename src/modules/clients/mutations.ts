import { and, eq, sql } from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { clients } from "@/db/schema/clients";

import { ClientsError, pgCodeOf } from "./errors";
import {
  lockClient,
  getClientByName,
  getContextKind,
  parseWorkspace,
  type Client,
} from "./queries";
import {
  type CreateClientInput,
  createClientInputSchema,
  cleanClientName,
  parseClientsInput,
  type RenameClientInput,
  renameClientInputSchema,
} from "./schemas";

// Écritures du module clients (ADR-002) : workspaceId en premier, transaction de withUserDb en dernier,
// filtre explicite sur workspaceId en plus de la RLS. Aucun nom de client dans une erreur ni un journal : une
// 23505 sur l'unique `name_key` porte la clé dans son `detail`, elle est traduite en `client_name_taken` sans
// que l'erreur brute soit propagée ni journalisée. Le nom est vérifié AVANT l'écriture (une erreur SQL
// abandonnerait la transaction) ; le 23505 qui reste possible (deux écritures simultanées) donne le même
// code, sans détail d'archivage.

/** Erreur « nom pris » d'après le client qui le porte (archivé : l'écran propose de le désarchiver). */
function nameTaken(holder: { id: string; archived: boolean }): ClientsError {
  return holder.archived
    ? new ClientsError("client_name_taken", { archived: true, id: holder.id })
    : new ClientsError("client_name_taken", { archived: false });
}

/**
 * Crée un client. Sans parent : `contextId` d'un espace Pro du workspace (obligatoire). Avec parent (une marque) :
 * le parent est un client du workspace, actif et sans parent (un seul niveau) ; la marque prend son espace, et un
 * `contextId` différent est refusé. Le côté (`context_kind`) est posé par la base (défaut `pro`), jamais par l'app.
 */
export async function createClient(
  workspaceId: string,
  input: CreateClientInput,
  tx: UserTx,
): Promise<Client> {
  const workspace = parseWorkspace(workspaceId);
  const parsed = parseClientsInput(createClientInputSchema, input);
  const name = cleanClientName(parsed.name);

  let contextId: string;
  if (parsed.parentId !== undefined) {
    const parent = await lockClient(workspace, parsed.parentId, "share", tx);
    if (!parent) throw new ClientsError("client_not_found");
    if (parent.parentId !== null) throw new ClientsError("client_depth");
    if (parent.archived) throw new ClientsError("client_parent_archived");
    if (
      parsed.contextId !== undefined &&
      parsed.contextId !== parent.contextId
    ) {
      throw new ClientsError("client_context_mismatch");
    }
    contextId = parent.contextId;
  } else {
    if (parsed.contextId === undefined)
      throw new ClientsError("invalid_params");
    const kind = await getContextKind(workspace, parsed.contextId, tx);
    if (kind === null) throw new ClientsError("context_not_found");
    if (kind !== "pro") throw new ClientsError("client_private_context");
    contextId = parsed.contextId;
  }

  const taken = await getClientByName(workspace, name, tx);
  if (taken) throw nameTaken(taken);

  try {
    // INSERT écrit en SQL : app_backend n'a le droit INSERT que sur (workspace_id, context_id, parent_id,
    // name), et Drizzle émettrait `default` pour les colonnes omises.
    const result = await tx.execute<{ id: string }>(sql`
      insert into ${clients} (workspace_id, context_id, parent_id, name)
      values (${workspace}::uuid, ${contextId}::uuid, ${parsed.parentId ?? null}::uuid, ${name}::text)
      returning id`);
    const row = result.rows[0]!;
    return {
      id: row.id,
      name,
      contextId,
      parentId: parsed.parentId ?? null,
      archived: false,
    };
  } catch (error) {
    const code = pgCodeOf(error);
    if (code === "23505")
      throw new ClientsError("client_name_taken", { archived: false });
    // Espace passé en Privé entre la lecture et l'écriture (clients_context_fk) : client_private_context.
    // Le parent est verrouillé (share) : sa FK ne peut plus échouer ici.
    if (code === "23503") throw new ClientsError("client_private_context");
    throw error;
  }
}

/** Renomme un client (archivé compris). Même nom à la casse et aux accents près : permis pour le même client. */
export async function renameClient(
  workspaceId: string,
  input: RenameClientInput,
  tx: UserTx,
): Promise<Client> {
  const workspace = parseWorkspace(workspaceId);
  const { id, name: rawName } = parseClientsInput(
    renameClientInputSchema,
    input,
  );
  const name = cleanClientName(rawName);

  const existing = await lockClient(workspace, id, "update", tx);
  if (!existing) throw new ClientsError("client_not_found");
  const taken = await getClientByName(workspace, name, tx);
  if (taken && taken.id !== id) throw nameTaken(taken);

  try {
    const [row] = await tx
      .update(clients)
      .set({ name })
      .where(and(eq(clients.workspaceId, workspace), eq(clients.id, id)))
      .returning({ id: clients.id });
    // RLS : un UPDATE refusé par la policy ne lève pas, il ne modifie rien.
    if (!row) throw new ClientsError("client_not_found");
    return {
      id,
      name,
      contextId: existing.contextId,
      parentId: existing.parentId,
      archived: existing.archived,
    };
  } catch (error) {
    if (pgCodeOf(error) === "23505")
      throw new ClientsError("client_name_taken", { archived: false });
    throw error;
  }
}
