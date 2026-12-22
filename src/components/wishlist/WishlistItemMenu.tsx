"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Menu de la ligne d'une envie, sur le modèle de `ItemMenu` des Courses : bouton « … » de 44 px à droite de la
// ligne (hors du bouton qui coche), menu de Base UI opaque (styles de `chip-styles`). Modifier ouvre une feuille
// avec le formulaire de l'envie ; Supprimer ouvre une confirmation (une envie porte un lien, un prix, une image :
// pas de suppression au tap, et pas de délai d'« Annuler » à gérer). Les feuilles sont montées hors du menu ;
// `finalFocus={false}` sur le menu quand une feuille s'ouvre (elle rend elle-même le focus au bouton « … »).
// Feuille : coque `ListSheet` des Courses (Dialog de Base UI, opaque, tiroir bas sur mobile).
import { Menu } from "@base-ui/react/menu";
import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type RefObject, useRef, useState, useTransition } from "react";

import {
  previewLink,
  removeWishlistItem,
  updateWishlistItem,
} from "@/app/(app)/lists/wishlist/actions";
import { settleAction } from "@/lib/settle-action";
import type { WishlistItem } from "@/modules/wishlist/queries";

import { ListSheet } from "../shopping/ListSheet";
import { SavingStatus } from "../shopping/SavingStatus";
import {
  chipItemClass,
  chipPopupClass,
  chipPositionerClass,
  chipPositionerProps,
} from "../tasks/chip-styles";
import { priceInputValue } from "./price";
import {
  WishlistForm,
  type WishlistCategoryOption,
  type WishlistFormPayload,
} from "./WishlistForm";
import { useWishlistMessages } from "./use-wishlist-messages";

type WishlistItemMenuProps = {
  item: WishlistItem;
  categories: WishlistCategoryOption[];
};

export function WishlistItemMenu({ item, categories }: WishlistItemMenuProps) {
  const t = useTranslations("wishlist");
  const locale = useLocale();
  const { failureOf } = useWishlistMessages();
  const [sheet, setSheet] = useState<"edit" | "remove" | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  async function save(payload: WishlistFormPayload): Promise<string | null> {
    const outcome = await settleAction(() =>
      updateWishlistItem(item.id, payload),
    );
    const failure = failureOf(outcome);
    if (failure === null) setSheet(null);
    return failure;
  }

  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          ref={triggerRef}
          aria-label={t("itemMenu.trigger", { title: item.title })}
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Ellipsis aria-hidden="true" className="size-5" strokeWidth={2} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner
            {...chipPositionerProps}
            align="end"
            className={chipPositionerClass}
          >
            <Menu.Popup
              className={chipPopupClass}
              finalFocus={sheet === null ? undefined : false}
            >
              <Menu.Item
                className={chipItemClass}
                onClick={() => setSheet("edit")}
              >
                <Pencil
                  aria-hidden="true"
                  className="size-4 shrink-0"
                  strokeWidth={2}
                />
                {t("itemMenu.edit")}
              </Menu.Item>
              <Menu.Item
                className={chipItemClass}
                onClick={() => setSheet("remove")}
              >
                <Trash2
                  aria-hidden="true"
                  className="size-4 shrink-0 text-destructive"
                  strokeWidth={2}
                />
                {t("itemMenu.remove")}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <ListSheet
        open={sheet === "edit"}
        onOpenChange={(open) => setSheet(open ? "edit" : null)}
        finalFocus={triggerRef}
        title={t("edit.title")}
      >
        {sheet === "edit" && (
          <WishlistForm
            mode="edit"
            categories={categories}
            initial={{
              title: item.title,
              url: item.url ?? "",
              brand: item.brand ?? "",
              price: priceInputValue(item.priceCents, locale),
              priority: item.priority,
              categoryId: item.categoryId,
              imageUrl: item.imageUrl,
            }}
            previewLink={previewLink}
            onSubmit={save}
            onCancel={() => setSheet(null)}
          />
        )}
      </ListSheet>
      <RemoveSheet
        item={item}
        open={sheet === "remove"}
        onOpenChange={(open) => setSheet(open ? "remove" : null)}
        returnFocusRef={triggerRef}
      />
    </>
  );
}

type RemoveSheetProps = {
  item: WishlistItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLElement | null>;
};

function RemoveSheet({
  item,
  open,
  onOpenChange,
  returnFocusRef,
}: RemoveSheetProps) {
  const t = useTranslations("wishlist");
  const { failureOf } = useWishlistMessages();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Ouverture : message d'avant effacé (état ajusté au rendu, pas d'effet).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setError(null);
  }

  function confirm() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const outcome = await settleAction(() => removeWishlistItem(item.id));
      const failure = failureOf(outcome);
      // Après un `await`, une mise à jour sort de la transition : remise dedans (gotchas).
      startTransition(() => {
        if (failure === null) onOpenChange(false);
        else setError(failure);
      });
    });
  }

  return (
    <ListSheet
      open={open}
      onOpenChange={onOpenChange}
      finalFocus={returnFocusRef}
      title={t("remove.title")}
      description={t("remove.description", { title: item.title })}
    >
      <SavingStatus pending={pending} className="block min-h-5" />
      {error !== null && (
        <p role="alert" className="text-small font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => onOpenChange(false)}
          className="min-h-11 cursor-pointer rounded-full border border-border bg-secondary px-5 text-body font-semibold text-secondary-foreground disabled:opacity-60"
        >
          {t("remove.cancel")}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={confirm}
          className="min-h-11 cursor-pointer rounded-full bg-destructive px-5 text-body font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60"
        >
          {t("remove.confirm")}
        </button>
      </div>
    </ListSheet>
  );
}
