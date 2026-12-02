import { and, count, eq, isNotNull, sql } from "drizzle-orm";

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
  clientIdSchema,
  type RenameClientInput,
  renameClientInputSchema,
  type SetClientParentInput,
  setClientParentInputSchema,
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

/** Vue publique d'un client relu après écriture. */
function view(c: Client): Client {
  return {
    id: c.id,
    name: c.name,
    contextId: c.contextId,
    parentId: c.parentId,
    archived: c.archived,
  };
}

/**
 * Rattache un client à un parent (une marque), ou le détache (`parentId: null`). Un seul niveau : le client ne
 * doit pas avoir de marques, le parent ne doit pas être une marque. Même espace, parent actif. Le client est
 * verrouillé en `update`, le parent en `share` : une création de marque ou un archivage concurrent attend.
 */
export async function setClientParent(
  workspaceId: string,
  input: SetClientParentInput,
  tx: UserTx,
): Promise<Client> {
  const workspace = parseWorkspace(workspaceId);
  const { id, parentId } = parseClientsInput(setClientParentInputSchema, input);
  if (parentId === id) throw new ClientsError("invalid_params");

  const client = await lockClient(workspace, id, "update", tx);
  if (!client) throw new ClientsError("client_not_found");

  if (parentId !== null) {
    // Un parent a au plus un niveau : un client qui porte des marques (archivées comprises) ne devient pas marque.
    const [brands] = await tx
      .select({ n: count() })
      .from(clients)
      .where(and(eq(clients.workspaceId, workspace), eq(clients.parentId, id)));
    if ((brands?.n ?? 0) > 0) throw new ClientsError("client_depth");

    const parent = await lockClient(workspace, parentId, "share", tx);
    if (!parent) throw new ClientsError("client_not_found");
    if (parent.parentId !== null) throw new ClientsError("client_depth");
    if (parent.archived) throw new ClientsError("client_parent_archived");
    if (parent.contextId !== client.contextId)
      throw new ClientsError("client_context_mismatch");
  }

  try {
    const [row] = await tx
      .update(clients)
      .set({ parentId })
      .where(and(eq(clients.workspaceId, workspace), eq(clients.id, id)))
      .returning({ id: clients.id });
    // RLS : un UPDATE refusé par la policy ne lève pas, il ne modifie rien.
    if (!row) throw new ClientsError("client_not_found");
    return view({ ...client, parentId });
  } catch (error) {
    // clients_parent_fk (même espace) : espace différent malgré la lecture (jamais attendu, parent verrouillé).
    if (pgCodeOf(error) === "23503")
      throw new ClientsError("client_context_mismatch");
    throw error;
  }
}

/**
 * Archive un client. Un parent archive aussi ses marques actives, au même horodatage (`now()` : un seul
 * instant pour toute la transaction) ; une marque déjà archivée garde le sien. Sans effet si déjà archivé.
 */
export async function archiveClient(
  workspaceId: string,
  id: string,
  tx: UserTx,
): Promise<Client> {
  const workspace = parseWorkspace(workspaceId);
  const clientId = parseClientsInput(clientIdSchema, id);
  const client = await lockClient(workspace, clientId, "update", tx);
  if (!client) throw new ClientsError("client_not_found");
  if (client.archived) return view(client);

  // Un seul UPDATE : le client et ses marques actives. Le verrou `update` du parent bloque tout rattachement
  // de marque concurrent (setClientParent, createClient prennent `share` sur lui).
  const rows = await tx
    .update(clients)
    .set({ archivedAt: sql`now()` })
    .where(
      and(
        eq(clients.workspaceId, workspace),
        sql`(${clients.id} = ${clientId}::uuid or (${clients.parentId} = ${clientId}::uuid and ${clients.archivedAt} is null))`,
      ),
    )
    .returning({ id: clients.id });
  if (!rows.some((r) => r.id === clientId))
    throw new ClientsError("client_not_found");
  return view({ ...client, archived: true });
}

/**
 * Désarchive un client. Un parent rend ses marques archivées au MÊME horodatage que lui, et seulement
 * celles-là (comparaison faite par la base : un `Date` JavaScript perd les microsecondes). Une marque dont le
 * parent est archivé est refusée : `client_parent_archived`. Sans effet si déjà actif.
 */
export async function unarchiveClient(
  workspaceId: string,
  id: string,
  tx: UserTx,
): Promise<Client> {
  const workspace = parseWorkspace(workspaceId);
  const clientId = parseClientsInput(clientIdSchema, id);
  const client = await lockClient(workspace, clientId, "update", tx);
  if (!client) throw new ClientsError("client_not_found");
  if (!client.archived) return view(client);

  if (client.parentId !== null) {
    const parent = await lockClient(workspace, client.parentId, "share", tx);
    if (parent?.archived) throw new ClientsError("client_parent_archived");
  }

  // Marques d'abord, tant que l'horodatage du parent est encore là ; puis le client lui-même.
  await tx
    .update(clients)
    .set({ archivedAt: null })
    .where(
      and(
        eq(clients.workspaceId, workspace),
        eq(clients.parentId, clientId),
        isNotNull(clients.archivedAt),
        sql`${clients.archivedAt} = (select c.archived_at from ${clients} c where c.workspace_id = ${workspace}::uuid and c.id = ${clientId}::uuid)`,
      ),
    );
  const [row] = await tx
    .update(clients)
    .set({ archivedAt: null })
    .where(and(eq(clients.workspaceId, workspace), eq(clients.id, clientId)))
    .returning({ id: clients.id });
  if (!row) throw new ClientsError("client_not_found");
  return view({ ...client, archived: false });
}
