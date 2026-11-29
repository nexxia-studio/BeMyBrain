import "server-only";

import { guestReadList } from "@/db/guest-db";
import { deferAfterResponse } from "@/lib/defer-after-response";
import { guestCodeOf } from "./errors";
import { publishRev, reportRealtimeFailure } from "@/modules/shopping/realtime";

// Signal temps réel d'une écriture de l'invité (tâche 30), appelé par actions.ts APRÈS le succès de
// guest.add_item / guest.set_checked (la fonction SQL a commité : une instruction, un commit). `channel_id` et
// `rev` sont relus par `guest.read_list` (aucune fonction SQL ajoutée), jamais pris du client. Envoyé après la
// réponse quand Next le permet. Ne lève jamais : une panne du signal n'échoue pas l'écriture de l'invité.
// Le hachage du jeton est le seul identifiant manipulé ; ni lui ni le jeton ne sont journalisés.
// raccourci: `read_list` relit tous les articles pour n'en tirer que `channel_id` et `rev` (plafond de 300) —
// une fonction SQL légère si le volume de l'invité se voit.
export async function signalGuestWrite(tokenHash: string): Promise<void> {
  await deferAfterResponse(async () => {
    try {
      const list = await guestReadList(tokenHash);
      await publishRev(list.channel_id, list.rev);
    } catch (error) {
      // Lien révoqué entre l'écriture et la relecture : cas normal, ni journal ni Sentry.
      if (guestCodeOf(error) === "invalid-link") return;
      // Base injoignable : l'erreur n'est pas lue (le pilote y porte hôte et mot de passe).
      reportRealtimeFailure("read");
    }
  });
}
