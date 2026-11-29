import "server-only";

import { after } from "next/server";

/**
 * Exécute une tâche après l'envoi de la réponse quand Next le permet (`after`), sinon tout de suite (hors
 * requête : tests, scripts). La tâche ne doit jamais lever : elle attrape ses propres erreurs.
 */
export async function deferAfterResponse(
  task: () => Promise<void>,
): Promise<void> {
  try {
    after(task);
  } catch {
    await task();
  }
}
