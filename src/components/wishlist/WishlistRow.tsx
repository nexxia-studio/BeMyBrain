"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Ligne d'une envie : carte claire de la surface « Creux » (comme une ligne des Courses, `ShoppingItemRow`). Seul
// le rond est la cible du tap (`role="checkbox"`, 44 px) : il coche « acheté » ; le tap sur la ligne ne fait rien. Pastille ronde, image fixe
// 56 px (repli neutre), titre saisi (jamais traduit), puis prix en euros (formaté par Intl selon la langue,
// depuis `priceCents`) précédé de la marque saisie si elle existe (même ton secondaire), catégorie et badge de priorité (icône et teinte de la charte, jamais la couleur seule).
// Acheté : pastille pleine et titre barré en texte secondaire. Le lien du produit est un vrai lien HORS du bouton
// qui coche (jamais un lien dans un bouton) : `target="_blank"`, `rel="noopener noreferrer"`, https seulement
// (garanti par le module). Emplacement `actions` : le menu de la ligne, à droite.
// Aucun composant d'animation dans la ligne ; retour au toucher en CSS.
import { Check, ExternalLink } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";

import { cn } from "@/lib/utils";
import type { WishlistItem } from "@/modules/wishlist/queries";

import { SavingStatus } from "../shopping/SavingStatus";
import { TASK_LIST_ROW_SURFACE_CLASSES } from "../tasks/task-list-layout";
import { formatPrice } from "./price";
import {
  wishlistPriorityBadgeClasses,
  WISHLIST_PRIORITY_ICONS,
} from "./priority";
import { WishlistImage } from "./WishlistImage";

type WishlistRowProps = {
  item: WishlistItem;
  categoryLabel: string;
  /** Dernier tap non enregistré : message sous la ligne, l'envie est revenue à son état. */
  failed: boolean;
  /** Écriture en cours sur cette ligne : « Enregistrement… » après 1 s. */
  saving?: boolean;
  onToggle: (item: WishlistItem) => void;
  /** Emplacement du menu de la ligne. */
  actions?: React.ReactNode;
};

export function WishlistRow({
  item,
  categoryLabel,
  failed,
  saving = false,
  onToggle,
  actions,
}: WishlistRowProps) {
  const t = useTranslations("wishlist");
  const tPriority = useTranslations("wishlist.priorities");
  const locale = useLocale();
  const titleId = useId();
  const metaId = useId();
  const purchased = item.purchasedAt !== null;
  const PriorityIcon = WISHLIST_PRIORITY_ICONS[item.priority];

  return (
    <div
      className={cn(
        "relative flex flex-col rounded-lg",
        TASK_LIST_ROW_SURFACE_CLASSES,
        "pointer-fine:has-[button:hover]:outline-input",
      )}
    >
      <div className="flex min-h-11 items-center">
        <button
          type="button"
          role="checkbox"
          aria-checked={purchased}
          aria-labelledby={titleId}
          aria-describedby={metaId}
          onClick={() => onToggle(item)}
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg"
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex size-5.5 shrink-0 items-center justify-center rounded-full border-2",
              purchased
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-row",
            )}
          >
            {purchased && <Check className="size-3.5" strokeWidth={3} />}
          </span>
        </button>
        <div className="flex min-h-11 min-w-0 flex-1 items-center gap-3 py-2.5 pr-3.5">
          <WishlistImage src={item.imageUrl} />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            {/* Contenu saisi : jamais traduit. */}
            <span
              id={titleId}
              className={cn(
                "text-body break-words",
                purchased
                  ? "text-muted-foreground line-through"
                  : "text-foreground",
              )}
            >
              {item.title}
            </span>
            <span
              id={metaId}
              className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-caption text-muted-foreground"
            >
              {item.brand !== null && (
                <span className="min-w-0 break-words">{item.brand}</span>
              )}
              {item.priceCents !== null && (
                <span className="font-semibold text-foreground">
                  {formatPrice(item.priceCents, locale)}
                </span>
              )}
              <span>{categoryLabel}</span>
              <span className={wishlistPriorityBadgeClasses(item.priority)}>
                <PriorityIcon
                  aria-hidden="true"
                  className="size-4"
                  strokeWidth={2}
                />
                <span className="sr-only">{tPriority(item.priority)}</span>
              </span>
            </span>
          </span>
        </div>
        <SavingStatus
          pending={saving}
          className="pointer-events-none shrink-0 px-1.5"
        />
        {item.url !== null && (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("list.openLink", { title: item.title })}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ExternalLink
              aria-hidden="true"
              className="size-4.5"
              strokeWidth={2}
            />
          </a>
        )}
        {actions}
      </div>
      {failed && (
        <p role="alert" className="px-3.5 pb-2.5 text-caption text-destructive">
          {t("list.notSaved")}
        </p>
      )}
    </div>
  );
}
