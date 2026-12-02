import type { Context } from "@/modules/core/queries";

import type { ClientListItem } from "./queries";

// Assemblage pur de l'écran Réglages > Clients (sans base : testable seul, et importable par un composant).

export type ClientRow = ClientListItem & { openTaskCount: number };

export type ClientSpace = {
  id: string;
  name: string;
  clients: ClientRow[];
};

/**
 * Une section par espace Pro (les espaces Privés n'ont pas de client), par nom (français) ; dans chacune, les
 * clients dans l'ordre reçu de `listClients` (parent puis ses marques). `openCounts` : absent = 0.
 */
export function buildClientSpaces(
  contexts: Pick<Context, "id" | "name" | "side">[],
  clients: ClientListItem[],
  openCounts: Map<string, number>,
): ClientSpace[] {
  return contexts
    .filter((space) => space.side === "pro")
    .sort((a, b) => a.name.localeCompare(b.name, "fr"))
    .map((space) => ({
      id: space.id,
      name: space.name,
      clients: clients
        .filter((client) => client.contextId === space.id)
        .map((client) => ({
          ...client,
          openTaskCount: openCounts.get(client.id) ?? 0,
        })),
    }));
}
