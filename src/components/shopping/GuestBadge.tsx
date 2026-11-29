"use client";

// Pastille « invité » (DESIGN.md § 5, Pastilles de contexte : `chip-neutral`, encre ≥ 11,16:1 sur son fond),
// côté propriétaire, sur les articles ajoutés par une personne du lien. Pas d'icône, pas de couleur nouvelle.
// `shrink-0` : le libellé de l'article se coupe, jamais la pastille. Dans le bouton de la ligne : la zone
// tactile de 44 px ne change pas et la pastille entre dans le nom accessible (« Pain invité »).
import { useTranslations } from "next-intl";

import { contextChipClass } from "../tasks/context-chip-class";

export function GuestBadge() {
  const t = useTranslations("guest");
  return (
    <span className={`shrink-0 ${contextChipClass("neutral")}`}>
      {t("badge")}
    </span>
  );
}
