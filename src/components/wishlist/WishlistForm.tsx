"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Formulaire d'une envie (ajout en ligne en tête de liste, modification dans une feuille), modèle : le champ
// d'ajout des Courses (`QuickAddField`). Lien, titre, prix en euros, priorité, catégorie ; surface des champs de
// la charte (DESIGN.md § 5, Champs : `border-input bg-row`), police `text-base` (16 px : sinon iOS zoome), zones
// tactiles de 44 px, libellé visible au-dessus de chaque champ. AUCUN bouton « + » rond ni flottant : seul le
// bouton « Ajouter » du formulaire (une autre session refait le bouton d'ajout des Courses, BRAIN-83).
// Pré-remplissage par l'aperçu (BRAIN-106) : titre, prix, marque s'ils sont vides à l'arrivée de la réponse, et
// catégorie seulement si l'utilisateur n'y a pas touché ET qu'elle vaut encore « Autre » (option dont la clé de
// base est celle de l'aperçu, sinon « Autre »). Jamais d'écrasement. Aperçu abouti pour le lien envoyé : l'ajout
// passe `fillFromPreview: false` (le serveur ne recomplète pas prix et marque effacés à la main).
// Aperçu du lien : au collage (le champ est relu après le collage) et à la sortie du champ, un lien `https://` est
// envoyé à `previewLink` ; le titre n'est pré-rempli QUE s'il est vide au moment de la réponse (fonction de mise à
// jour : jamais d'écrasement d'une saisie), l'image s'affiche dans la place réservée à gauche (aucun saut de mise en
// page, repli neutre sans image). Échec, refus ou panne de l'aperçu : rien ne s'affiche, le formulaire reste
// utilisable (jamais bloquant). L'appel passe par `settleAction` (jamais un `catch {}` nu).
// Envoi : champs en lecture seule pendant l'appel, jamais `disabled` (le focus partirait) ; après un `await`, la
// remise à zéro est replacée dans la transition (gotchas). Échec : saisie gardée, message sous le formulaire.
// Le formulaire ne connaît aucune Server Action : l'appelant fournit `previewLink` et `onSubmit` (message d'échec
// traduit, ou null si c'est enregistré) ; testable seul.
import { ChevronDown, Link2 } from "lucide-react";
import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useRef, useState, useTransition } from "react";

import type { PreviewLinkResult } from "@/app/(app)/lists/wishlist/actions";
import { settleAction } from "@/lib/settle-action";
import { cn } from "@/lib/utils";
import type { Priority } from "@/modules/wishlist/schemas";

import { priceInputValue } from "./price";
import { SavingStatus } from "../shopping/SavingStatus";
import { WISHLIST_PRIORITIES, WISHLIST_PRIORITY_ICONS } from "./priority";
import { WishlistImage } from "./WishlistImage";

export type WishlistCategoryOption = {
  id: string;
  label: string;
  /** Clé de base (`list_categories.key`), null pour une catégorie perso. */
  key: string | null;
  /** « Autre » : catégorie par défaut. */
  isOther: boolean;
};

export type WishlistFormValues = {
  title: string;
  url: string;
  brand: string;
  /** Euros saisis (« 19,90 »). */
  price: string;
  priority: Priority;
  categoryId: string;
};

/** Ce que reçoit l'action : l'ajout omet les champs vides, la modification les efface (`null`). */
export type WishlistFormPayload = {
  title: string;
  url?: string | null;
  brand?: string | null;
  price?: string | null;
  priority: Priority;
  categoryId: string;
};

export type WishlistSubmitOptions = { fillFromPreview?: boolean };

export type WishlistFormProps = {
  mode: "add" | "edit";
  categories: WishlistCategoryOption[];
  /** Valeurs de départ (modification). */
  initial?: Partial<WishlistFormValues> & { imageUrl?: string | null };
  previewLink: (url: string) => Promise<PreviewLinkResult>;
  /** Enregistre ; renvoie le message d'échec à afficher, ou null si c'est enregistré. */
  onSubmit: (
    payload: WishlistFormPayload,
    options?: WishlistSubmitOptions,
  ) => Promise<string | null>;
  /** Modification : ferme la feuille. */
  onCancel?: () => void;
};

const FIELD_CLASSES =
  "min-h-11 w-full rounded-lg border border-input bg-row px-3.5 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring read-only:opacity-60";
const LABEL_CLASSES = "text-small font-medium text-muted-foreground";

function defaultCategoryId(categories: WishlistCategoryOption[]): string {
  return (categories.find((c) => c.isOther) ?? categories[0])?.id ?? "";
}

function toPayload(
  mode: "add" | "edit",
  v: WishlistFormValues,
): WishlistFormPayload {
  const url = v.url.trim();
  const price = v.price.trim();
  const brand = v.brand.trim();
  const payload: WishlistFormPayload = {
    title: v.title.trim(),
    priority: v.priority,
    categoryId: v.categoryId,
  };
  if (mode === "edit") {
    payload.url = url === "" ? null : url;
    payload.price = price === "" ? null : price;
    payload.brand = brand === "" ? null : brand;
  } else {
    if (url !== "") payload.url = url;
    if (price !== "") payload.price = price;
    if (brand !== "") payload.brand = brand;
  }
  return payload;
}

export function WishlistForm({
  mode,
  categories,
  initial,
  previewLink,
  onSubmit,
  onCancel,
}: WishlistFormProps) {
  const t = useTranslations("wishlist");
  const tPriority = useTranslations("wishlist.priorities");
  const locale = useLocale();
  const ids = {
    link: useId(),
    title: useId(),
    brand: useId(),
    price: useId(),
    category: useId(),
    error: useId(),
    group: useId(),
  };
  const start: WishlistFormValues = {
    title: initial?.title ?? "",
    url: initial?.url ?? "",
    brand: initial?.brand ?? "",
    price: initial?.price ?? "",
    priority: initial?.priority ?? "medium",
    categoryId: initial?.categoryId ?? defaultCategoryId(categories),
  };
  const [values, setValues] = useState<WishlistFormValues>(start);
  const [image, setImage] = useState<string | null>(initial?.imageUrl ?? null);
  const [previewing, setPreviewing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  // Dernier lien dont l'aperçu a été demandé (pas de nouvel appel pour le même) et valeur courante du champ.
  const asked = useRef<string | null>(initial?.url ?? null);
  const latestUrl = useRef(start.url);
  // Lien dont l'aperçu a abouti (sert à `fillFromPreview: false`) ; catégorie touchée par l'utilisateur.
  const previewed = useRef<string | null>(null);
  const categoryTouched = useRef(false);

  function set<K extends keyof WishlistFormValues>(
    key: K,
    value: WishlistFormValues[K],
  ) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  async function runPreview(raw: string) {
    const url = raw.trim();
    if (!/^https:\/\//i.test(url) || url === asked.current) return;
    asked.current = url;
    setPreviewing(true);
    const outcome = await settleAction(() => previewLink(url));
    // Un autre lien est demandé depuis, ou le champ a changé : cette réponse est périmée.
    if (asked.current !== url || latestUrl.current.trim() !== url) {
      if (asked.current === url) setPreviewing(false);
      return;
    }
    setPreviewing(false);
    if (!outcome.ok || !outcome.value.ok) {
      setImage(null);
      return;
    }
    const { title, imageUrl, priceCents, brand, categoryKey } = outcome.value;
    previewed.current = url;
    setImage(imageUrl);
    // Jamais d'écrasement : chaque champ n'est posé que s'il est vide (catégorie : intacte et sur « Autre »).
    const fallbackId = defaultCategoryId(categories);
    const targetId =
      categories.find((c) => c.key === categoryKey)?.id ?? fallbackId;
    setValues((v) => {
      const next = { ...v };
      if (title && v.title.trim() === "") next.title = title;
      if (priceCents !== null && v.price.trim() === "")
        next.price = priceInputValue(priceCents, locale);
      if (brand && v.brand.trim() === "") next.brand = brand;
      if (!categoryTouched.current && v.categoryId === fallbackId)
        next.categoryId = targetId;
      return next;
    });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (values.title.trim() === "" && values.url.trim() === "") {
      titleRef.current?.focus({ preventScroll: true });
      return;
    }
    // Synchrone, dans le geste (Entrée ou bouton) : garde le clavier d'iOS ouvert.
    if (mode === "add") linkRef.current?.focus({ preventScroll: true });
    setError(null);
    startTransition(async () => {
      const payload = toPayload(mode, values);
      const failure =
        mode === "add" && previewed.current === values.url.trim()
          ? await onSubmit(payload, { fillFromPreview: false })
          : await onSubmit(payload);
      startTransition(() => {
        if (failure !== null) {
          setError(failure);
          return;
        }
        if (mode === "add") {
          setValues({
            ...start,
            title: "",
            url: "",
            brand: "",
            price: "",
            priority: "medium",
            categoryId: defaultCategoryId(categories),
          });
          setImage(null);
          asked.current = null;
          previewed.current = null;
          categoryTouched.current = false;
          latestUrl.current = "";
        }
      });
    });
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      data-wishlist-form={mode}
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
      <div className="flex items-start gap-3">
        {/* Place de l'image : toujours réservée (repli neutre sans image), rien ne bouge à l'arrivée de l'aperçu. */}
        <motion.span
          key={image ?? "none"}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="mt-6 shrink-0"
        >
          <WishlistImage src={image} />
        </motion.span>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex min-h-5 items-baseline justify-between gap-2">
              <label htmlFor={ids.link} className={LABEL_CLASSES}>
                {t("form.linkLabel")}
              </label>
              <span
                aria-live="polite"
                className="text-caption text-muted-foreground"
              >
                {previewing ? t("form.previewing") : null}
              </span>
            </div>
            <div className="flex min-h-11 items-center rounded-lg border border-input bg-row has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-[input:read-only]:opacity-60">
              <span
                aria-hidden="true"
                className="flex size-11 shrink-0 items-center justify-center text-muted-foreground"
              >
                <Link2 className="size-4.5" strokeWidth={2} />
              </span>
              <input
                id={ids.link}
                ref={linkRef}
                type="url"
                inputMode="url"
                value={values.url}
                readOnly={pending}
                maxLength={2048}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={t("form.linkPlaceholder")}
                onChange={(event) => {
                  latestUrl.current = event.target.value;
                  set("url", event.target.value);
                  // Lien vidé : l'aperçu d'avant n'a plus lieu d'être, et le même lien recollé est redemandé.
                  if (event.target.value.trim() === "") {
                    setImage(null);
                    setPreviewing(false);
                    asked.current = null;
                    previewed.current = null;
                  }
                }}
                // Le champ est relu après le collage (le texte collé peut s'ajouter à ce qui y est).
                onPaste={() =>
                  setTimeout(
                    () => void runPreview(linkRef.current?.value ?? ""),
                    0,
                  )
                }
                onBlur={(event) => void runPreview(event.target.value)}
                className="min-h-11 min-w-0 flex-1 bg-transparent pr-3.5 text-base text-foreground outline-none placeholder:text-muted-foreground"
              />
            </div>
          </div>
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
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.brand} className={LABEL_CLASSES}>
              {t("form.brandLabel")}
            </label>
            <input
              id={ids.brand}
              type="text"
              value={values.brand}
              readOnly={pending}
              maxLength={60}
              autoComplete="off"
              placeholder={t("form.brandPlaceholder")}
              onChange={(event) => set("brand", event.target.value)}
              className={FIELD_CLASSES}
            />
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={ids.price} className={LABEL_CLASSES}>
            {t("form.priceLabel")}
          </label>
          <input
            id={ids.price}
            type="text"
            inputMode="decimal"
            value={values.price}
            readOnly={pending}
            maxLength={10}
            autoComplete="off"
            placeholder={t("form.pricePlaceholder")}
            onChange={(event) => set("price", event.target.value)}
            className={FIELD_CLASSES}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={ids.category} className={LABEL_CLASSES}>
            {t("form.categoryLabel")}
          </label>
          <div className="relative">
            <select
              id={ids.category}
              value={values.categoryId}
              disabled={pending}
              onChange={(event) => {
                categoryTouched.current = true;
                set("categoryId", event.target.value);
              }}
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
      </div>
      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className={cn(LABEL_CLASSES, "mb-1.5")}>
          {t("form.priorityLabel")}
        </legend>
        <div className="flex gap-2">
          {WISHLIST_PRIORITIES.map((priority) => {
            const Icon = WISHLIST_PRIORITY_ICONS[priority];
            return (
              <label key={priority} className="relative min-w-0 flex-auto">
                <input
                  type="radio"
                  name={ids.group}
                  value={priority}
                  checked={values.priority === priority}
                  disabled={pending}
                  onChange={() => set("priority", priority)}
                  className="peer sr-only"
                />
                <span
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-border bg-secondary px-3 text-small font-semibold text-secondary-foreground",
                    "peer-checked:border-transparent peer-checked:bg-primary peer-checked:text-primary-foreground",
                    "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-disabled:opacity-60",
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className="size-4 shrink-0"
                    strokeWidth={2}
                  />
                  <span
                    className="truncate"
                    data-testid="wishlist-priority-label"
                  >
                    {tPriority(priority)}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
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
