"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Écran Wishlist (spec « Wishlist »), modèle : `ShoppingList`. Colonne bornée (`max-w-3xl`), une colonne à toutes
// les largeurs. Ordre : formulaire d'ajout EN LIGNE en tête (aucun bouton « + » rond ni flottant), puis la section
// « À acheter » (priorité, puis récence : tri du module), puis « Acheté », repliée par défaut (bouton d'en-tête,
// `aria-expanded`). État vide : une tuile de verre.
// Un tap coche « acheté », optimiste : `useOptimistic` pose l'état dans le geste, avant tout `await` ; la ligne reste
// à sa place 600 ms après le dernier tap (rien ne saute sous le pouce) puis passe dans l'autre section. Échec
// (`settleAction`) : retour à l'état d'avant et « Pas enregistré, réessaie. » sous la ligne. Une envie n'a jamais
// deux appels en vol. Le rendu serveur (`refresh()` de l'action) apporte l'état enregistré.
import { ChevronDown, Gift } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";

import {
  addWishlistItem,
  markPurchased,
  previewLink,
} from "@/app/(app)/lists/wishlist/actions";
import {
  removeWishlistCategory,
  saveWishlistCategory,
} from "@/app/(app)/lists/wishlist/category-actions";
import { settleAction } from "@/lib/settle-action";
import { splitAndSort } from "@/modules/wishlist/order";
import type { WishlistItem } from "@/modules/wishlist/queries";

import { CategoryManager } from "../lists/CategoryManager";
import {
  TASK_ROWS_CLASSES,
  TASK_SECTION_CLASSES,
  TASK_SECTION_HEADER_CLASSES,
  TASK_SECTION_HEADING_TEXT,
} from "../tasks/task-list-layout";
import {
  WishlistForm,
  type WishlistCategoryOption,
  type WishlistFormPayload,
  type WishlistSubmitOptions,
} from "./WishlistForm";
import { WishlistItemMenu } from "./WishlistItemMenu";
import { WishlistRow } from "./WishlistRow";
import { useWishlistMessages } from "./use-wishlist-messages";

/** Délai sans nouveau tap avant qu'une envie ne change de section (comme les Courses). */
const MOVE_DELAY_MS = 600;

type Toggle = { itemId: string; purchased: boolean };

function applyToggle(
  items: readonly WishlistItem[],
  { itemId, purchased }: Toggle,
): WishlistItem[] {
  return items.map((i) =>
    i.id === itemId ? { ...i, purchasedAt: purchased ? new Date() : null } : i,
  );
}

type WishlistListProps = {
  /** Non achetés, déjà triés par la lecture. */
  open: WishlistItem[];
  /** Achetés, déjà triés par la lecture. */
  purchased: WishlistItem[];
  categories: WishlistCategoryOption[];
};

export function WishlistList({
  open,
  purchased,
  categories,
}: WishlistListProps) {
  const t = useTranslations("wishlist");
  const { failureOf } = useWishlistMessages();
  const all = useMemo(() => [...open, ...purchased], [open, purchased]);
  const [items, applyOptimistic] = useOptimistic(all, applyToggle);
  const [, startTransition] = useTransition();
  const [failedIds, setFailedIds] = useState<ReadonlySet<string>>(new Set());
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());
  const [purchasedShown, setPurchasedShown] = useState(false);
  const inFlight = useRef(new Set<string>());
  // Section d'origine des envies touchées pendant une rafale de taps, gardée 600 ms après le dernier tap.
  const [frozen, setFrozen] = useState<ReadonlyMap<string, boolean> | null>(
    null,
  );
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const sections = useMemo(() => {
    const byId = new Map(items.map((i) => [i.id, i]));
    const grouping = items.map((i) =>
      frozen?.has(i.id)
        ? {
            ...i,
            purchasedAt: frozen.get(i.id)
              ? (i.purchasedAt ?? i.createdAt)
              : null,
          }
        : i,
    );
    const split = splitAndSort(grouping);
    return {
      open: split.open.map((i) => byId.get(i.id)!),
      purchased: split.purchased.map((i) => byId.get(i.id)!),
    };
  }, [items, frozen]);

  // Envies par catégorie (achetées comprises), pour la confirmation de suppression : aucune requête en plus.
  const itemCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const i of all) counts[i.categoryId] = (counts[i.categoryId] ?? 0) + 1;
    return counts;
  }, [all]);

  const labels = useMemo(
    () => new Map(categories.map((c) => [c.id, c.label])),
    [categories],
  );

  async function add(
    payload: WishlistFormPayload,
    options?: WishlistSubmitOptions,
  ): Promise<string | null> {
    return failureOf(
      // Un seul argument sans option : l'action n'est pas appelée avec un `undefined` en second.
      await settleAction(() =>
        options ? addWishlistItem(payload, options) : addWishlistItem(payload),
      ),
    );
  }

  function toggle(item: WishlistItem) {
    if (inFlight.current.has(item.id)) return;
    inFlight.current.add(item.id);
    const now = item.purchasedAt !== null;
    setFrozen((kept) => {
      const next = new Map(kept ?? []);
      if (!next.has(item.id)) next.set(item.id, now);
      return next;
    });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setFrozen(null), MOVE_DELAY_MS);
    setFailedIds((ids) => without(ids, item.id));
    setSavingIds((ids) => new Set(ids).add(item.id));
    startTransition(async () => {
      applyOptimistic({ itemId: item.id, purchased: !now });
      const outcome = await settleAction(() => markPurchased(item.id, !now));
      inFlight.current.delete(item.id);
      // États non optimistes : mises à jour urgentes, hors transition (comme les Courses).
      setSavingIds((ids) => without(ids, item.id));
      if (!(outcome.ok && outcome.value.ok))
        setFailedIds((ids) => new Set(ids).add(item.id));
    });
  }

  const row = (item: WishlistItem) => (
    <li key={item.id}>
      <WishlistRow
        item={item}
        categoryLabel={labels.get(item.categoryId) ?? ""}
        failed={failedIds.has(item.id)}
        saving={savingIds.has(item.id)}
        onToggle={toggle}
        actions={<WishlistItemMenu item={item} categories={categories} />}
      />
    </li>
  );
  const headingText = `${TASK_SECTION_HEADING_TEXT} text-foreground uppercase`;
  const purchasedRows = "wishlist-purchased-rows";

  return (
    <div className="flex w-full max-w-3xl flex-1 flex-col gap-grid">
      <div className="-mb-2 flex justify-end">
        <CategoryManager
          kind="wishlist"
          categories={categories}
          itemCounts={itemCounts}
          save={saveWishlistCategory}
          remove={removeWishlistCategory}
        />
      </div>
      <WishlistForm
        mode="add"
        categories={categories}
        previewLink={previewLink}
        onSubmit={add}
      />
      {items.length === 0 ? (
        <section className="glass flex w-full flex-col items-start gap-3 rounded-tile p-tile">
          <span className="flex size-11 items-center justify-center rounded-lg bg-row text-link">
            <Gift aria-hidden="true" className="size-5.5" strokeWidth={2} />
          </span>
          <p className="max-w-prose text-body text-foreground">
            {t("list.empty")}
          </p>
        </section>
      ) : (
        <>
          {sections.open.length > 0 ? (
            <section
              aria-labelledby="wishlist-open"
              className={TASK_SECTION_CLASSES}
            >
              <div className={TASK_SECTION_HEADER_CLASSES}>
                <h2
                  id="wishlist-open"
                  className={`${headingText} min-w-0 flex-1`}
                >
                  {t("list.toBuyTitle")}
                </h2>
                <span
                  className={`${TASK_SECTION_HEADING_TEXT} text-foreground`}
                >
                  {t("list.toBuyCount", { count: sections.open.length })}
                </span>
              </div>
              <ul className={TASK_ROWS_CLASSES}>{sections.open.map(row)}</ul>
            </section>
          ) : (
            <p className="px-1 text-small text-foreground">
              {t("list.allBought")}
            </p>
          )}
          {sections.purchased.length > 0 && (
            <section
              aria-labelledby="wishlist-purchased"
              className={TASK_SECTION_CLASSES}
            >
              <div className={TASK_SECTION_HEADER_CLASSES}>
                <h2
                  id="wishlist-purchased"
                  className={`${headingText} min-w-0 flex-1`}
                >
                  <button
                    type="button"
                    aria-expanded={purchasedShown}
                    aria-controls={purchasedRows}
                    onClick={() => setPurchasedShown((v) => !v)}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2 text-left uppercase"
                  >
                    {t("list.purchasedTitle")}
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-4 shrink-0 ${purchasedShown ? "" : "-rotate-90"}`}
                    />
                  </button>
                </h2>
                <span
                  className={`${TASK_SECTION_HEADING_TEXT} text-foreground`}
                >
                  {t("list.purchasedCount", {
                    count: sections.purchased.length,
                  })}
                </span>
              </div>
              <ul
                id={purchasedRows}
                hidden={!purchasedShown}
                className={purchasedShown ? TASK_ROWS_CLASSES : "hidden"}
              >
                {sections.purchased.map(row)}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function without(ids: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(ids);
  next.delete(id);
  return next;
}
