import "server-only";

import { withUserDb } from "@/db/client";
import { isRejectedToken } from "@/modules/core/membership";

import { getShoppingChannel } from "./queries";
import { publishRev, reportRealtimeFailure } from "./realtime";

// Signal temps réel d'une écriture de l'app (tâche 30). Appelé par runWebAction, point d'entrée unique des
// écritures du canal web : `channelBeforeWrite` AVANT l'action (seulement pour révoquer et régénérer), puis
// `signalAfterWrite` APRÈS le commit de la transaction de l'action (un abonné relirait sinon l'ancien état, et
// un rollback ne publie rien : l'action a levé, on n'arrive jamais ici).
// `rev` et `channel_id` sont relus en base, jamais pris du client. Rien ici ne lève : une panne du signal ne
// fait pas échouer une écriture réussie.
// `shopping.setAisleOrder` ne publie rien : elle n'avance pas `rev` (décision du plan, préférence personnelle).
// raccourci: une lecture de plus par écriture pour obtenir `channel_id` (les mutations ne le renvoient pas) —
// le renvoyer depuis bumpRev (returning) si la latence ou le volume se voit.

const ITEM_WRITES: ReadonlySet<string> = new Set([
  "shopping.addItem",
  "shopping.checkItem",
  "shopping.uncheckItem",
  "shopping.renameItem",
  "shopping.removeItem",
  "shopping.clearChecked",
  "shopping.moveItemToAisle",
]);
const CREATE_SHARE = "shopping.createShareLink";
// Changent `channel_id` : les invités connectés sont sur l'ANCIEN canal, c'est là que le signal doit partir.
const ROTATING_SHARE: ReadonlySet<string> = new Set([
  "shopping.regenerateShareLink",
  "shopping.revokeShareLink",
]);

/** Vrai pour une action qui sait signaler ; sert à ne rien lire pour les autres modules. */
export function isRotatingShareAction(name: unknown): name is string {
  return typeof name === "string" && ROTATING_SHARE.has(name);
}

/** Canal courant de la liste, lu AVANT une action qui le change ; null sans liste ou en cas de panne. */
export async function channelBeforeWrite(
  name: unknown,
  token: string,
  workspaceId: string,
): Promise<string | null> {
  if (!isRotatingShareAction(name)) return null;
  try {
    const current = await withUserDb(token, (tx) =>
      getShoppingChannel(workspaceId, tx),
    );
    return current?.channelId ?? null;
  } catch (error) {
    // Jeton expiré entre la garde et la lecture : la session n'est plus valable, pas une panne du signal.
    if (isRejectedToken(error)) return null;
    // L'erreur n'est pas lue (le pilote y porte hôte et mot de passe).
    reportRealtimeFailure("read");
    return null;
  }
}

/** Faut-il signaler cette écriture réussie ? Lit seulement le nom et deux champs fixes du résultat. */
function shouldSignal(name: string, result: unknown): boolean {
  if (ITEM_WRITES.has(name)) {
    // Rien à vider : aucune écriture, `rev` inchangé.
    return !(
      name === "shopping.clearChecked" &&
      (result as { removed?: unknown } | null)?.removed === 0
    );
  }
  if (name === CREATE_SHARE)
    return (result as { created?: unknown } | null)?.created === true;
  return ROTATING_SHARE.has(name);
}

/**
 * Publie `{ rev }` après une écriture réussie. `previousChannelId` : canal lu avant la rotation
 * (révoquer, régénérer), sur lequel le signal part pour que les invités relisent et tombent sur « lien invalide ».
 */
export async function signalAfterWrite(
  name: string,
  result: unknown,
  previousChannelId: string | null,
  token: string,
  workspaceId: string,
): Promise<void> {
  if (!shouldSignal(name, result)) return;
  try {
    const current = await withUserDb(token, (tx) =>
      getShoppingChannel(workspaceId, tx),
    );
    if (!current) return;
    const rotating = ROTATING_SHARE.has(name);
    const channelId = rotating ? previousChannelId : current.channelId;
    if (!channelId) return;
    await publishRev(channelId, current.rev);
  } catch (error) {
    // Jeton expiré pendant after() : silence, ce n'est pas une panne de lecture.
    if (isRejectedToken(error)) return;
    reportRealtimeFailure("read");
  }
}
