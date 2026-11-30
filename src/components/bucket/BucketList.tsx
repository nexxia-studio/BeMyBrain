"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Écran Bucket List (spec « Bucket List »), modèle : `WishlistList`. Colonne bornée (`max-w-3xl`), une colonne à
// toutes les largeurs. Ordre : formulaire d'ajout EN LIGNE en tête (aucun bouton « + » rond ni flottant), puis la
// section « À faire » (date croissante, sans date en dernier : tri du module), puis « Faits », repliée par défaut
// (bouton d'en-tête, `aria-expanded`). État vide : une tuile de verre.
// Un tap coche « fait », optimiste : `useOptimistic` pose l'état dans le geste, avant tout `await` ; la ligne reste
// à sa place 600 ms après le dernier tap (rien ne saute sous le pouce) puis passe dans l'autre section. Échec
// (`settleAction`) : retour à l'état d'avant et « Pas enregistré, réessaie. » sous la ligne. Une envie n'a jamais
// deux appels en vol. Le rendu serveur (`refresh()` de l'action) apporte l'état enregistré.
import { ChevronDown, Compass } from "lucide-react";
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
  addBucketItem,
  markBucketDone,
} from "@/app/(app)/lists/bucket/actions";
import {
  removeBucketCategory,
  saveBucketCategory,
} from "@/app/(app)/lists/bucket/category-actions";
import { settleAction } from "@/lib/settle-action";
import { splitAndSort } from "@/modules/bucket/order";
import type { BucketItem } from "@/modules/bucket/queries";

import { CategoryManager } from "../lists/CategoryManager";
import {
  TASK_ROWS_CLASSES,
  TASK_SECTION_CLASSES,
  TASK_SECTION_HEADER_CLASSES,
  TASK_SECTION_HEADING_TEXT,
} from "../tasks/task-list-layout";
import {
  BucketForm,
  type BucketCategoryOption,
  type BucketFormPayload,
} from "./BucketForm";
import { BucketItemMenu } from "./BucketItemMenu";
import { BucketRow } from "./BucketRow";
import { useBucketMessages } from "./use-bucket-messages";

/** Délai sans nouveau tap avant qu'une envie ne change de section (comme les Courses et la Wishlist). */
const MOVE_DELAY_MS = 600;

type Toggle = { itemId: string; done: boolean };

function applyToggle(
  items: readonly BucketItem[],
  { itemId, done }: Toggle,
): BucketItem[] {
  return items.map((i) =>
    i.id === itemId ? { ...i, doneAt: done ? new Date() : null } : i,
  );
}

type BucketListProps = {
  /** Non faits, déjà triés par la lecture. */
  open: BucketItem[];
  /** Faits, déjà triés par la lecture. */
  done: BucketItem[];
  categories: BucketCategoryOption[];
};

export function BucketList({ open, done, categories }: BucketListProps) {
  const t = useTranslations("bucket");
  const { failureOf } = useBucketMessages();
  const all = useMemo(() => [...open, ...done], [open, done]);
  const [items, applyOptimistic] = useOptimistic(all, applyToggle);
  const [, startTransition] = useTransition();
  const [failedIds, setFailedIds] = useState<ReadonlySet<string>>(new Set());
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());
  const [doneShown, setDoneShown] = useState(false);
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
            doneAt: frozen.get(i.id) ? (i.doneAt ?? i.createdAt) : null,
          }
        : i,
    );
    const split = splitAndSort(grouping);
    return {
      open: split.open.map((i) => byId.get(i.id)!),
      done: split.done.map((i) => byId.get(i.id)!),
    };
  }, [items, frozen]);

  // Envies par catégorie (faites comprises), pour la confirmation de suppression : aucune requête en plus.
  const itemCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const i of all) counts[i.categoryId] = (counts[i.categoryId] ?? 0) + 1;
    return counts;
  }, [all]);

  const labels = useMemo(
    () => new Map(categories.map((c) => [c.id, c.label])),
    [categories],
  );

  async function add(payload: BucketFormPayload): Promise<string | null> {
    return failureOf(await settleAction(() => addBucketItem(payload)));
  }

  function toggle(item: BucketItem) {
    if (inFlight.current.has(item.id)) return;
    inFlight.current.add(item.id);
    const now = item.doneAt !== null;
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
      applyOptimistic({ itemId: item.id, done: !now });
      const outcome = await settleAction(() => markBucketDone(item.id, !now));
      inFlight.current.delete(item.id);
      // États non optimistes : mises à jour urgentes, hors transition (comme les Courses).
      setSavingIds((ids) => without(ids, item.id));
      if (!(outcome.ok && outcome.value.ok))
        setFailedIds((ids) => new Set(ids).add(item.id));
    });
  }

  const row = (item: BucketItem) => (
    <li key={item.id}>
      <BucketRow
        item={item}
        categoryLabel={labels.get(item.categoryId) ?? ""}
        failed={failedIds.has(item.id)}
        saving={savingIds.has(item.id)}
        onToggle={toggle}
        actions={<BucketItemMenu item={item} categories={categories} />}
      />
    </li>
  );
  const headingText = `${TASK_SECTION_HEADING_TEXT} text-foreground uppercase`;
  const doneRows = "bucket-done-rows";

  return (
    <div className="flex w-full max-w-3xl flex-1 flex-col gap-grid">
      <div className="-mb-2 flex justify-end">
        <CategoryManager
          kind="bucket"
          categories={categories}
          itemCounts={itemCounts}
          save={saveBucketCategory}
          remove={removeBucketCategory}
        />
      </div>
      <BucketForm mode="add" categories={categories} onSubmit={add} />
      {items.length === 0 ? (
        <section className="glass flex w-full flex-col items-start gap-3 rounded-tile p-tile">
          <span className="flex size-11 items-center justify-center rounded-lg bg-row text-link">
            <Compass aria-hidden="true" className="size-5.5" strokeWidth={2} />
          </span>
          <p className="max-w-prose text-body text-foreground">
            {t("list.empty")}
          </p>
        </section>
      ) : (
        <>
          {sections.open.length > 0 ? (
            <section
              aria-labelledby="bucket-open"
              className={TASK_SECTION_CLASSES}
            >
              <div className={TASK_SECTION_HEADER_CLASSES}>
                <h2
                  id="bucket-open"
                  className={`${headingText} min-w-0 flex-1`}
                >
                  {t("list.toDoTitle")}
                </h2>
                <span
                  className={`${TASK_SECTION_HEADING_TEXT} text-foreground`}
                >
                  {t("list.toDoCount", { count: sections.open.length })}
                </span>
              </div>
              <ul className={TASK_ROWS_CLASSES}>{sections.open.map(row)}</ul>
            </section>
          ) : (
            <p className="px-1 text-small text-foreground">
              {t("list.allDone")}
            </p>
          )}
          {sections.done.length > 0 && (
            <section
              aria-labelledby="bucket-done"
              className={TASK_SECTION_CLASSES}
            >
              <div className={TASK_SECTION_HEADER_CLASSES}>
                <h2
                  id="bucket-done"
                  className={`${headingText} min-w-0 flex-1`}
                >
                  <button
                    type="button"
                    aria-expanded={doneShown}
                    aria-controls={doneRows}
                    onClick={() => setDoneShown((v) => !v)}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2 text-left uppercase"
                  >
                    {t("list.doneTitle")}
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-4 shrink-0 ${doneShown ? "" : "-rotate-90"}`}
                    />
                  </button>
                </h2>
                <span
                  className={`${TASK_SECTION_HEADING_TEXT} text-foreground`}
                >
                  {t("list.doneCount", { count: sections.done.length })}
                </span>
              </div>
              <ul
                id={doneRows}
                hidden={!doneShown}
                className={doneShown ? TASK_ROWS_CLASSES : "hidden"}
              >
                {sections.done.map(row)}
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
