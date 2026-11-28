import type { GuestList } from "@/db/guest-db";
import { AISLE_KEYS, type AisleKey } from "@/modules/shopping/aisles";
import {
  type AisleGroup,
  groupByAisle,
  resolveAisleOrder,
  type ShoppingItem,
} from "@/modules/shopping/list-view";

const isAisleKey = (key: string): key is AisleKey =>
  (AISLE_KEYS as readonly string[]).includes(key);

/**
 * Ce que la page montre de la liste du lien : rayons non vides dans l'ordre du propriétaire, articles non
 * cochés puis cochés. Champ par champ, jamais un spread : ni `rev`, ni `channel_id`, ni rien d'ajouté un jour
 * à la réponse de la base ne passe au rendu. Un rayon inconnu retombe dans « Divers ».
 */
export function toGuestAisles(list: GuestList): AisleGroup[] {
  const items: ShoppingItem[] = list.items.map((item) => ({
    id: item.id,
    label: item.label,
    aisleKey: isAisleKey(item.aisle_key) ? item.aisle_key : "other",
    checkedAt: item.checked_at === null ? null : new Date(item.checked_at),
    addedByGuest: item.added_by_guest,
  }));
  return groupByAisle(items, resolveAisleOrder(list.aisle_order));
}
