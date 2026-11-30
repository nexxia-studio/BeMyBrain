"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Ligne d'une envie de vie : carte claire de la surface « Creux » (comme `WishlistRow`). Seul le rond est la cible du
// tap (`role="checkbox"`, 44 px) : il coche « fait ». Pastille ronde, intitulé saisi (jamais
// traduit), puis catégorie et date (jour calendaire formaté par Intl, sans passer par `Date("AAAA-MM-JJ")`).
// Date dépassée d'une envie non faite : simple mention « date dépassée » en texte (pas de couleur d'alerte, la
// charte n'en réserve pas à un retard : ni rouge ni orange). Fait : pastille pleine et intitulé barré.
// Emplacement `actions` : le menu de la ligne, à droite. Aucun composant d'animation dans la ligne.
import { Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";

import { cn } from "@/lib/utils";
import type { BucketItem } from "@/modules/bucket/queries";

import { SavingStatus } from "../shopping/SavingStatus";
import { TASK_LIST_ROW_SURFACE_CLASSES } from "../tasks/task-list-layout";
import { formatDueDay, isPastDay } from "./due-day";

type BucketRowProps = {
  item: BucketItem;
  categoryLabel: string;
  /** Dernier tap non enregistré : message sous la ligne, l'envie est revenue à son état. */
  failed: boolean;
  /** Écriture en cours sur cette ligne : « Enregistrement… » après 1 s. */
  saving?: boolean;
  onToggle: (item: BucketItem) => void;
  /** Emplacement du menu de la ligne. */
  actions?: React.ReactNode;
};

export function BucketRow({
  item,
  categoryLabel,
  failed,
  saving = false,
  onToggle,
  actions,
}: BucketRowProps) {
  const t = useTranslations("bucket");
  const locale = useLocale();
  const titleId = useId();
  const metaId = useId();
  const done = item.doneAt !== null;
  const overdue = !done && item.dueOn !== null && isPastDay(item.dueOn);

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
          aria-checked={done}
          aria-labelledby={titleId}
          aria-describedby={metaId}
          onClick={() => onToggle(item)}
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg"
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex size-5.5 shrink-0 items-center justify-center rounded-full border-2",
              done
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-row",
            )}
          >
            {done && <Check className="size-3.5" strokeWidth={3} />}
          </span>
        </button>
        <div className="flex min-h-11 min-w-0 flex-1 items-center gap-3 py-2.5 pr-3.5">
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            {/* Contenu saisi : jamais traduit. */}
            <span
              id={titleId}
              className={cn(
                "text-body break-words",
                done ? "text-muted-foreground line-through" : "text-foreground",
              )}
            >
              {item.title}
            </span>
            <span
              id={metaId}
              className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-caption text-muted-foreground"
            >
              <span>{categoryLabel}</span>
              {item.dueOn !== null && (
                <span
                  data-overdue={overdue ? "true" : undefined}
                  className={cn(overdue && "font-semibold text-foreground")}
                >
                  {formatDueDay(item.dueOn, locale)}
                  {overdue && ` · ${t("list.overdue")}`}
                </span>
              )}
            </span>
          </span>
        </div>
        <SavingStatus
          pending={saving}
          className="pointer-events-none shrink-0 px-1.5"
        />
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
