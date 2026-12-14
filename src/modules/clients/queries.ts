import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  max,
} from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { clients } from "@/db/schema/clients";
import { contexts } from "@/db/schema/core";
import { tasks } from "@/db/schema/tasks";
import {
  lookupKey as foldName,
  matchExactName,
  matchName,
} from "@/modules/core/name-key";
import { uuidSchema } from "@/modules/core/schemas";
import { openStatusCategories } from "@/modules/tasks/sides";

import { ClientsError } from "./errors";
import {
  clientIdSchema,
  type ListClientsOptions,
  listClientsOptionsSchema,
  parseClientsInput,
} from "./schemas";

// Lectures du module clients (ADR-004). workspaceId en premier, transaction de withUserDb (RLS active) en
// dernier, filtre explicite sur workspaceId en plus de la RLS (ADR-002).

export type Client = {
  id: string;
  name: string;
  contextId: string;
  parentId: string | null;
  archived: boolean;
};

export type ClientListItem = Client & {
  parentName: string | null;
  /** Marques actives (les archivées ne comptent pas). */
  brandCount: number;
};

/** Un client avec son horodatage d'archivage (interne au module : l'archivage de groupe le compare). */
export type ClientRecord = Client & { archivedAt: Date | null };

export function parseWorkspace(workspaceId: unknown): string {
  return parseClientsInput(uuidSchema, workspaceId);
}

/** Clé de recherche d'un nom saisi (voir core/name-key) ; une valeur qui n'est pas une chaîne est refusée. */
export function lookupKey(name: unknown): string {
  if (typeof name !== "string") throw new ClientsError("invalid_params");
  return foldName(name);
}

const columns = {
  id: clients.id,
  name: clients.name,
  contextId: clients.contextId,
  parentId: clients.parentId,
  archivedAt: clients.archivedAt,
};

function toRecord(row: {
  id: string;
  name: string;
  contextId: string;
  parentId: string | null;
  archivedAt: Date | null;
}): ClientRecord {
  return { ...row, archived: row.archivedAt !== null };
}

/** Client du workspace (archivé compris) ; null si absent. */
export async function getClient(
  workspaceId: string,
  id: string,
  tx: UserTx,
): Promise<ClientRecord | null> {
  const workspace = parseWorkspace(workspaceId);
  const clientId = parseClientsInput(clientIdSchema, id);
  const [row] = await tx
    .select(columns)
    .from(clients)
    .where(and(eq(clients.workspaceId, workspace), eq(clients.id, clientId)));
  return row ? toRecord(row) : null;
}

/**
 * Client du workspace lu avec un verrou de ligne (`share` : bloque archivage et déplacement concurrents le
 * temps de la transaction ; `update` avant de le modifier). Modèle : lockTask (tasks). À utiliser par toute
 * écriture qui pose ou lit un parent (createClient, setClientParent, archiveClient, unarchiveClient).
 *
 * Ordre unique des verrous, contre les interblocages : PARENT AVANT MARQUE. Une écriture qui touche une marque
 * verrouille d'abord son parent (ou ses deux parents, ancien et nouveau, par id croissant), puis la marque, et
 * relit `parentId` après le verrou (déplacé entre-temps : on recommence). Archiver un parent prend le parent
 * en `update` puis met à jour ses marques : il est donc cohérent avec cet ordre.
 */
export async function lockClient(
  workspaceId: string,
  id: string,
  mode: "share" | "update",
  tx: UserTx,
): Promise<ClientRecord | null> {
  const workspace = parseWorkspace(workspaceId);
  const clientId = parseClientsInput(clientIdSchema, id);
  const [row] = await tx
    .select(columns)
    .from(clients)
    .where(and(eq(clients.workspaceId, workspace), eq(clients.id, clientId)))
    .for(mode);
  return row ? toRecord(row) : null;
}

/**
 * Client dont le nom a la même clé (casse et accents ignorés), archivé compris : l'erreur `client_name_taken`
 * en a besoin. Un seul résultat au plus (unique sur `(workspace_id, name_key)`).
 */
export async function getClientByName(
  workspaceId: string,
  name: string,
  tx: UserTx,
): Promise<ClientRecord | null> {
  const workspace = parseWorkspace(workspaceId);
  const key = lookupKey(name);
  const [row] = await tx
    .select(columns)
    .from(clients)
    .where(and(eq(clients.workspaceId, workspace), eq(clients.nameKey, key)));
  return row ? toRecord(row) : null;
}

/** Type d'un espace du workspace ; null si absent. */
export async function getContextKind(
  workspaceId: string,
  contextId: string,
  tx: UserTx,
): Promise<"private" | "pro" | null> {
  const workspace = parseWorkspace(workspaceId);
  const id = parseClientsInput(clientIdSchema, contextId);
  const [row] = await tx
    .select({ kind: contexts.kind })
    .from(contexts)
    .where(and(eq(contexts.workspaceId, workspace), eq(contexts.id, id)));
  if (!row) return null;
  return row.kind === "pro" ? "pro" : "private";
}

/**
 * Clients du workspace, groupés : chaque client sans parent suivi de ses marques, par nom (français).
 * Archivés exclus par défaut. `query` : mêmes règles que la syntaxe de saisie (`matchName`) ; une marque qui
 * correspond reste listée même si son parent ne correspond pas (`parentName` dit de qui elle est).
 */
// raccourci: lit tous les clients du workspace (ou de l'espace) puis groupe et filtre en JS — à passer en SQL au-delà de quelques centaines de clients.
export async function listClients(
  workspaceId: string,
  options: ListClientsOptions,
  tx: UserTx,
): Promise<ClientListItem[]> {
  const workspace = parseWorkspace(workspaceId);
  const { contextId, includeArchived, query } = parseClientsInput(
    listClientsOptionsSchema,
    options,
  );
  const rows = await tx
    .select(columns)
    .from(clients)
    .where(
      and(
        eq(clients.workspaceId, workspace),
        contextId === undefined ? undefined : eq(clients.contextId, contextId),
      ),
    )
    .orderBy(asc(clients.nameKey), asc(clients.id));

  // Requête vide ou d'espaces seuls : pas de recherche.
  const search = query?.trim() ? query : undefined;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const brandCount = new Map<string, number>();
  for (const r of rows) {
    if (r.parentId !== null && r.archivedAt === null) {
      brandCount.set(r.parentId, (brandCount.get(r.parentId) ?? 0) + 1);
    }
  }
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, "fr");
  const roots = rows.filter(
    (r) => r.parentId === null || !byId.has(r.parentId),
  );
  const ordered = roots
    .sort(byName)
    .flatMap((root) => [
      root,
      ...rows.filter((r) => r.parentId === root.id).sort(byName),
    ]);

  return ordered
    .filter((r) => includeArchived === true || r.archivedAt === null)
    .filter((r) => search === undefined || matchName(search, r.name) !== null)
    .map((r) => ({
      id: r.id,
      name: r.name,
      contextId: r.contextId,
      parentId: r.parentId,
      archived: r.archivedAt !== null,
      parentName:
        r.parentId === null ? null : (byId.get(r.parentId)?.name ?? null),
      brandCount: brandCount.get(r.id) ?? 0,
    }));
}

/** Nombre de clients proposés en puces : la spec en veut cinq. */
export const RECENT_CLIENTS_LIMIT = 5;

/**
 * Clients récents : les 5 clients non archivés dont une tâche ACTIVE (hors corbeille) a été créée le plus
 * récemment, du plus récent au plus ancien, tous espaces pro confondus. Un client sans tâche active n'y figure pas.
 */
export async function listRecentClients(
  workspaceId: string,
  tx: UserTx,
): Promise<Client[]> {
  const workspace = parseWorkspace(workspaceId);
  const lastTask = max(tasks.createdAt);
  const rows = await tx
    .select({
      id: clients.id,
      name: clients.name,
      contextId: clients.contextId,
      parentId: clients.parentId,
    })
    .from(clients)
    .innerJoin(
      tasks,
      and(
        eq(tasks.workspaceId, clients.workspaceId),
        eq(tasks.clientId, clients.id),
        isNull(tasks.deletedAt),
      ),
    )
    .where(and(eq(clients.workspaceId, workspace), isNull(clients.archivedAt)))
    .groupBy(clients.id)
    .orderBy(desc(lastTask), asc(clients.id))
    .limit(RECENT_CLIENTS_LIMIT);
  // Type public : ni archivedAt ni champ interne (la requête exclut déjà les archivés).
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    contextId: r.contextId,
    parentId: r.parentId,
    archived: false,
  }));
}

/**
 * Client désigné par son nom comme le fait une action (assistant, filtres) : casse et accents ignorés, forme
 * compacte, JAMAIS un préfixe. Archivés compris (l'appelant choisit quoi en faire). Null si aucun client, ou si
 * le nom en désigne plusieurs (deux noms qui ne diffèrent que par les espaces ou la ponctuation).
 */
export async function findClientByName(
  workspaceId: string,
  name: string,
  tx: UserTx,
): Promise<ClientListItem | null> {
  const all = await listClients(workspaceId, { includeArchived: true }, tx);
  const found = matchExactName(name, all);
  return found.length === 1 ? found[0]! : null;
}

/**
 * Tâches ouvertes (hors corbeille, catégorie de statut ouverte) par client du workspace : une seule requête
 * groupée. Un client sans tâche ouverte n'a pas d'entrée (l'appelant lit 0).
 */
export async function countOpenTasksByClient(
  workspaceId: string,
  tx: UserTx,
): Promise<Map<string, number>> {
  const workspace = parseWorkspace(workspaceId);
  const rows = await tx
    .select({ clientId: tasks.clientId, open: count() })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, workspace),
        isNotNull(tasks.clientId),
        isNull(tasks.deletedAt),
        inArray(tasks.statusCategory, [...openStatusCategories]),
      ),
    )
    .groupBy(tasks.clientId);
  return new Map(rows.map((r) => [r.clientId!, r.open]));
}
