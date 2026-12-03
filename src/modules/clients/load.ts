// Défense en plus : accès base, jamais dans un bundle client.
import "server-only";

import { withUserDb } from "@/db/client";
import { listAllContexts } from "@/modules/core/queries";

import { countOpenTasksByClient, listClients } from "./queries";
import { buildClientSpaces, type ClientSpace } from "./screen";

/**
 * Données de Réglages > Clients : espaces Pro, clients (archivés compris : l'interrupteur « Archivés » filtre
 * côté écran, sans aller-retour) et tâches ouvertes par client, lus dans UNE transaction avec le jeton de la
 * session (RLS active), `workspaceId` filtré. Point d'entrée de la page (src/app n'accède pas à la base).
 */
export function loadClientsScreen(
  token: string,
  workspaceId: string,
): Promise<ClientSpace[]> {
  return withUserDb(token, async (tx) => {
    const [contexts, clients, openCounts] = await Promise.all([
      listAllContexts(workspaceId, tx),
      listClients(workspaceId, { includeArchived: true }, tx),
      countOpenTasksByClient(workspaceId, tx),
    ]);
    return buildClientSpaces(contexts, clients, openCounts);
  });
}
