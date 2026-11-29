"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Formulaire d'une envie de vie (ajout en ligne en tête de liste, modification dans une feuille), modèle :
// `WishlistForm`. Intitulé (1–120), catégorie, date facultative (jour, passée ou future acceptée). Surface des
// champs de la charte (DESIGN.md § 5, Champs : `border-input bg-row`), police `text-base` (16 px : sinon iOS
// zoome), zones tactiles de 44 px, libellé visible au-dessus de chaque champ. AUCUN bouton « + » rond ni flottant :
// seul le bouton « Ajouter » du formulaire (une autre session refait le bouton d'ajout des Courses, BRAIN-83).
// Envoi : champs en lecture seule pendant l'appel, jamais `disabled` (le focus partirait) ; après un `await`, la
// remise à zéro est replacée dans la transition (gotchas). Échec : saisie gardée, message sous le formulaire.
// Le formulaire ne connaît aucune Server Action : l'appelant fournit `onSubmit` (message d'échec traduit, ou null
// si c'est enregistré) ; testable seul. Aucun import de zod ni du module (bundle client).
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, useTransition } from "react";

import { cn } from "@/lib/utils";

import { SavingStatus } from "../shopping/SavingStatus";

export type BucketCategoryOption = {
  id: string;
  label: string;
  /** « Autre » : catégorie par défaut. */
  isOther: boolean;
};

export type BucketFormValues = {
  title: string;
  categoryId: string;
  /** AAAA-MM-JJ, ou vide. */
  dueOn: string;
};

/** Ce que reçoit l'action : l'ajout omet la date vide, la modification l'efface (`null`). */
export type BucketFormPayload = {
  title: string;
  categoryId: string;
  dueOn?: string | null;
};

export type BucketFormProps = {
  mode: "add" | "edit";
  categories: BucketCategoryOption[];
  /** Valeurs de départ (modification). */
  initial?: Partial<BucketFormValues>;
  /** Enregistre ; renvoie le message d'échec à afficher, ou null si c'est enregistré. */
  onSubmit: (payload: BucketFormPayload) => Promise<string | null>;
  /** Modification : ferme la feuille. */
  onCancel?: () => void;
};

const FIELD_CLASSES =
  "min-h-11 w-full rounded-lg border border-input bg-row px-3.5 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring read-only:opacity-60";
const LABEL_CLASSES = "text-small font-medium text-muted-foreground";

function defaultCategoryId(categories: BucketCategoryOption[]): string {
  return (categories.find((c) => c.isOther) ?? categories[0])?.id ?? "";
}

function toPayload(
  mode: "add" | "edit",
  v: BucketFormValues,
): BucketFormPayload {
  const payload: BucketFormPayload = {
    title: v.title.trim(),
    categoryId: v.categoryId,
  };
  if (mode === "edit") payload.dueOn = v.dueOn === "" ? null : v.dueOn;
  else if (v.dueOn !== "") payload.dueOn = v.dueOn;
  return payload;
}

export function BucketForm({
  mode,
  categories,
  initial,
  onSubmit,
  onCancel,
}: BucketFormProps) {
  const t = useTranslations("bucket");
  const ids = {
    title: useId(),
    category: useId(),
    due: useId(),
    error: useId(),
  };
  const [values, setValues] = useState<BucketFormValues>({
    title: initial?.title ?? "",
    categoryId: initial?.categoryId ?? defaultCategoryId(categories),
    dueOn: initial?.dueOn ?? "",
  });
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  function set<K extends keyof BucketFormValues>(
    key: K,
    value: BucketFormValues[K],
  ) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (values.title.trim() === "") {
      titleRef.current?.focus({ preventScroll: true });
      return;
    }
    // Synchrone, dans le geste (Entrée ou bouton) : garde le clavier d'iOS ouvert.
    if (mode === "add") titleRef.current?.focus({ preventScroll: true });
    setError(null);
    startTransition(async () => {
      const failure = await onSubmit(toPayload(mode, values));
      startTransition(() => {
        if (failure !== null) {
          setError(failure);
          return;
        }
        if (mode === "add") {
          setValues({
            title: "",
            categoryId: values.categoryId,
            dueOn: "",
          });
        }
      });
    });
  }

  return (
    <form
      onSubmit={submit}
      data-bucket-form={mode}
      className={cn(
        "flex flex-col gap-3",
        mode === "add" && "glass rounded-tile p-3",
      )}
    >
      {mode === "add" && (
        <div className="flex min-h-5 items-baseline justify-between gap-2">
          <h2 className="font-heading text-body font-semibold text-foreground">
            {t("form.title")}
          </h2>
          <SavingStatus pending={pending} />
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.title} className={LABEL_CLASSES}>
          {t("form.titleLabel")}
        </label>
        <input
          id={ids.title}
          ref={titleRef}
          type="text"
          value={values.title}
          readOnly={pending}
          maxLength={120}
          autoComplete="off"
          enterKeyHint="send"
          placeholder={t("form.titlePlaceholder")}
          onChange={(event) => set("title", event.target.value)}
          className={FIELD_CLASSES}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={ids.category} className={LABEL_CLASSES}>
            {t("form.categoryLabel")}
          </label>
          <div className="relative">
            <select
              id={ids.category}
              value={values.categoryId}
              disabled={pending}
              onChange={(event) => set("categoryId", event.target.value)}
              className={cn(
                FIELD_CLASSES,
                "appearance-none pr-10 disabled:opacity-60",
              )}
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground"
              strokeWidth={2}
            />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={ids.due} className={LABEL_CLASSES}>
            {t("form.dueLabel")}
          </label>
          <input
            id={ids.due}
            type="date"
            value={values.dueOn}
            readOnly={pending}
            onChange={(event) => set("dueOn", event.target.value)}
            className={cn(FIELD_CLASSES, "appearance-none")}
          />
        </div>
      </div>
      {error !== null && (
        <p
          id={ids.error}
          role="alert"
          className="text-small font-medium text-destructive"
        >
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {mode === "edit" && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 cursor-pointer rounded-full border border-border bg-secondary px-5 text-body font-semibold text-secondary-foreground"
          >
            {t("form.cancel")}
          </button>
        )}
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 cursor-pointer rounded-lg bg-primary px-5 text-body font-semibold text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {mode === "add" ? t("form.submit") : t("form.save")}
        </button>
      </div>
    </form>
  );
}
