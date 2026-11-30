// Priorité d'un souhait → icône et teinte de la charte (mêmes échelles que les priorités de tâche, une seule
// source : `priority-icons.ts`). Haute = niveau 2, moyenne = 3, un jour = 4 ; jamais la couleur seule (l'icône
// et le libellé restent).
import type { Priority } from "@/modules/wishlist/schemas";

import {
  PRIORITY_BADGE_CLASSES,
  PRIORITY_ICONS,
  PRIORITY_TINT_CLASSES,
} from "../tasks/priority-icons";

// Liste recopiée de `PRIORITIES` (schemas.ts) : ce module tire zod, interdit côté client (docs/gotchas.md).
// `priority.test.ts` la compare à celle du module.
export const WISHLIST_PRIORITIES = [
  "high",
  "medium",
  "someday",
] as const satisfies readonly Priority[];

const LEVEL = { high: 2, medium: 3, someday: 4 } as const;

export const WISHLIST_PRIORITY_ICONS = {
  high: PRIORITY_ICONS[LEVEL.high],
  medium: PRIORITY_ICONS[LEVEL.medium],
  someday: PRIORITY_ICONS[LEVEL.someday],
} as const;

/** Badge carré de 20 px à la teinte du niveau (ligne de liste). */
export const wishlistPriorityBadgeClasses = (priority: Priority) =>
  `${PRIORITY_BADGE_CLASSES} ${PRIORITY_TINT_CLASSES[LEVEL[priority]]}`;
