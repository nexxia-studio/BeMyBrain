"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Feuille de création et de renommage d'une catégorie : la coque `ListSheet` (opaque, tiroir bas sur mobile,
// focus piégé, Échap) autour d'un champ Nom. Remontée à chaque ouverture (`key`) : jamais d'état précédent.
// Chaque appel passe par `settleAction` ; échec → message dans la feuille, saisie gardée. Après un `await`, les
// mises à jour reviennent dans `startTransition` (gotchas). Le serveur ne renvoie jamais un nom : « Désarchiver
// <nom> » prend le nom dans la liste chargée, par l'identifiant du serveur (`category_name_taken` archivée).
// raccourci: le focus de départ va au champ Nom (`initialFocus`) — sur iPhone il n'ouvre pas le clavier (focus
// hors geste, gotchas) ; un tap sur le champ l'ouvre. Relais synchrone si Antoine le juge gênant.
import { useTranslations } from "next-intl";
import {
  type FormEvent,
  type RefObject,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";

import { settleAction } from "@/lib/settle-action";
import type { CategorySpace } from "@/modules/tasks/categories-screen";
import type { TaskCategory } from "@/modules/tasks/queries";

import { ListSheet } from "../shopping/ListSheet";
import type { CategoryActions } from "./CategoryList";

export type CategorySheetTarget =
  | { mode: "create"; space: CategorySpace }
  | { mode: "edit"; space: CategorySpace; category: TaskCategory };

/** Recopie de `CATEGORY_NAME_MAX` (schemas.ts, avec zod), pour la borne du champ. */
const NAME_LIMIT = 40;

const FIELD_CLASSES =
  "min-h-11 w-full rounded-lg border border-input bg-row px-3.5 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring read-only:opacity-60";
const PRIMARY_BUTTON_CLASSES =
  "min-h-11 cursor-pointer rounded-full bg-primary px-5 text-body font-semibold text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON_CLASSES =
  "min-h-11 cursor-pointer rounded-full border border-border bg-secondary px-5 text-body font-semibold text-secondary-foreground disabled:cursor-not-allowed disabled:opacity-60";

type CategorySheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: CategorySheetTarget | null;
  /** Toutes les catégories chargées, tous espaces. */
  categories: TaskCategory[];
  actions: CategoryActions;
  onDone: () => void;
  finalFocus: RefObject<HTMLElement | null>;
};

export function CategorySheet({
  open,
  onOpenChange,
  target,
  categories,
  actions,
  onDone,
  finalFocus,
}: CategorySheetProps) {
  const t = useTranslations("taskCategories.sheet");
  const nameRef = useRef<HTMLInputElement>(null);
  if (target === null) return null;

  return (
    <ListSheet
      open={open}
      onOpenChange={onOpenChange}
      title={target.mode === "create" ? t("createTitle") : t("editTitle")}
      description={t("inSpace", { space: target.space.name })}
      initialFocus={nameRef}
      finalFocus={finalFocus}
    >
      <CategoryForm
        key={target.mode === "edit" ? target.category.id : "create"}
        target={target}
        categories={categories}
        actions={actions}
        onDone={onDone}
        nameRef={nameRef}
      />
    </ListSheet>
  );
}

type CategoryFormProps = Pick<
  CategorySheetProps,
  "categories" | "actions" | "onDone"
> & {
  target: CategorySheetTarget;
  nameRef: RefObject<HTMLInputElement | null>;
};

function CategoryForm({
  target,
  categories,
  actions,
  onDone,
  nameRef,
}: CategoryFormProps) {
  const t = useTranslations("taskCategories.sheet");
  const tErrors = useTranslations("tasks.errors");
  const tScreen = useTranslations("taskCategories");
  const errorId = useId();
  const category = target.mode === "edit" ? target.category : null;
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(category?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  /** Catégorie archivée qui porte le nom demandé (réponse `category_name_taken`). */
  const [takenId, setTakenId] = useState<string | null>(null);

  const unarchiveTarget =
    takenId !== null ? categories.find((c) => c.id === takenId) : undefined;

  function run(call: () => ReturnType<CategoryActions["save"]>) {
    if (pending) return;
    setError(null);
    setTakenId(null);
    startTransition(async () => {
      const outcome = await settleAction(call);
      startTransition(() => {
        if (!outcome.ok) return setError(tScreen("notSaved"));
        const value = outcome.value;
        if (value.ok) return onDone();
        const code = value.code;
        setError(
          code !== undefined && tErrors.has(code)
            ? tErrors(code)
            : tScreen("notSaved"),
        );
        if (code === "category_name_taken" && value.archived && value.id) {
          setTakenId(value.id);
        }
      });
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = name.trim();
    if (cleaned === "") return;
    if (category === null) {
      run(() => actions.save({ context: target.space.name, name: cleaned }));
      return;
    }
    if (cleaned === category.name) return onDone();
    run(() => actions.save({ id: category.id, name: cleaned }));
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-small font-medium text-muted-foreground">
          {t("nameLabel")}
        </span>
        <input
          ref={nameRef}
          type="text"
          value={name}
          readOnly={pending}
          maxLength={NAME_LIMIT}
          autoComplete="off"
          enterKeyHint="done"
          aria-describedby={error !== null ? errorId : undefined}
          onChange={(event) => setName(event.target.value)}
          className={FIELD_CLASSES}
        />
      </label>
      {error !== null && (
        <p
          id={errorId}
          role="alert"
          className="text-small font-medium text-destructive"
        >
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {unarchiveTarget !== undefined && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(() => actions.unarchive({ id: unarchiveTarget.id }))
            }
            className={SECONDARY_BUTTON_CLASSES}
          >
            {t("unarchive", { name: unarchiveTarget.name })}
          </button>
        )}
        <button
          type="submit"
          disabled={pending}
          className={PRIMARY_BUTTON_CLASSES}
        >
          {category === null ? t("create") : t("save")}
        </button>
      </div>
    </form>
  );
}
