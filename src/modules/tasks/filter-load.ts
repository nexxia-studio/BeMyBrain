// Défense en plus : accès base, jamais dans un bundle client.
import "server-only";

import { withUserDb } from "@/db/client";
import { listClients } from "@/modules/clients/queries";
import { listAllContexts } from "@/modules/core/queries";

import { listTaskCategories } from "./queries";

export type FilterClient = {
  id: string;
  name: string;
  contextId: string;
  /** Nom de l'espace du client. */
  context: string;
  parentId: string | null;
};

export type FilterCategory = {
  id: string;
  name: string;
  contextId: string;
  context: string;
};

export type FilterRefs = {
  clients: FilterClient[];
  categories: FilterCategory[];
};

/**
 * Clients et catégories ACTIFS pour les menus de filtre de `/tasks`, lus dans UNE transaction avec le jeton de
 * la session (RLS active), `workspaceId` filtré. Clients groupés (parent puis ses marques), catégories dans
 * l'ordre des espaces Pro. Point d'entrée de la page (src/app n'accède pas à la base).
 */
export function loadFilterRefs(
  token: string,
  workspaceId: string,
): Promise<FilterRefs> {
  return withUserDb(token, async (tx) => {
    const [contexts, clients, categories] = await Promise.all([
      listAllContexts(workspaceId, tx),
      listClients(workspaceId, {}, tx),
      listTaskCategories(workspaceId, {}, tx),
    ]);
    const spaceName = new Map(contexts.map((c) => [c.id, c.name]));
    return {
      clients: clients.map((c) => ({
        id: c.id,
        name: c.name,
        contextId: c.contextId,
        context: spaceName.get(c.contextId) ?? "",
        parentId: c.parentId,
      })),
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        contextId: c.contextId,
        context: spaceName.get(c.contextId) ?? "",
      })),
    };
  });
}
