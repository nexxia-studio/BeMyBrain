"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 2 · DENSITY 6.
// Bulle « Article supprimé · Annuler » (DESIGN.md § 5, « Bulle d'échec du tableau » : même bulle opaque, fixe au-dessus
// de la barre d'onglets sur mobile, en bas à droite dès 1024 px). Sous 1024 px, juste au-dessus du bouton rond (12 px
// d'air) : posée sur la barre visible (`--toast-above-fab-bar`), elle descend avec lui quand la barre se cache
// (`--toast-above-fab`, contexte `useTabBarHidden`, faux par défaut). Saisie ouverte (plus haute que le bouton) : le CSS
// la relève au-dessus du formulaire (`html:has([data-quick-add])`, `--toast-above-field`, globals.css). Dès 1024 px :
// au-dessus du champ collant (`--toast-above-field-lg`). Le nom saisi est dans le texte, jamais traduit. « Annuler » : `text-link`,
// 44 px. Aucune animation (elle apparaît et disparaît d'un coup, 5 s).
import { useTranslations } from "next-intl";

import { useTabBarHidden } from "../shell/TabBarVisibility";

import type { ShoppingItem } from "@/modules/shopping/list-view";

type RemovedToastProps = {
  item: ShoppingItem | null;
  onUndo: () => void;
};

export function RemovedToast({ item, onUndo }: RemovedToastProps) {
  const t = useTranslations("shopping.removed");
  const tabBarHidden = useTabBarHidden();
  return (
    <div
      data-removed-toast=""
      data-tabbar-hidden={tabBarHidden ? "true" : "false"}
      className="pointer-events-none fixed inset-x-page bottom-toast-above-fab-bar z-(--z-toast) flex justify-center transition-[bottom] duration-300 ease-(--ease-out-expo) data-[tabbar-hidden=true]:bottom-toast-above-fab lg:inset-x-auto lg:right-page lg:bottom-toast-above-field-lg"
    >
      {/* Région `status` toujours montée : seul son contenu change, pour que le lecteur d'écran l'annonce. */}
      <div role="status">
        {item !== null && (
          <div
            data-testid="removed-toast"
            className="pointer-events-auto flex max-w-full items-center gap-1 rounded-lg bg-popover pl-4 text-small font-medium text-foreground shadow-glass"
          >
            <span className="min-w-0 py-2 break-words">
              {t("message", { label: item.label })}
            </span>
            <button
              type="button"
              onClick={onUndo}
              className="min-h-11 shrink-0 cursor-pointer rounded-lg px-4 font-semibold text-link focus-visible:outline-2 focus-visible:outline-ring"
            >
              {t("undo")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
