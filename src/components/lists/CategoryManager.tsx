"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Gestionnaire de catégories, partagé Wishlist et Bucket List par `kind` (spec « Wishlist », Q5, scénario 9).
// Ouverture : un contrôle texte discret « Catégories » (44 px de haut, aucun bouton « + » rond ni flottant : une
// autre session refait le bouton d'ajout des Courses, BRAIN-83) qui ouvre la feuille `ListSheet` (opaque, tiroir
// bas sur mobile). Dans la feuille : une ligne par catégorie (renommer par un champ en ligne, supprimer avec une
// confirmation brève qui dit combien d'éléments passent en « Autre » quand le compte est connu), puis le champ
// de création. « Autre » n'a pas de bouton de suppression. Les libellés arrivent déjà résolus par la page
// (`resolveCategoryLabel` : catégorie de base non renommée = traduction, sinon texte figé) ; renommer une
// catégorie de base fige le texte, et aucun retour au libellé traduit n'est proposé.
// Le composant ne connaît aucune Server Action : l'appelant fournit `save` et `remove` ; testable seul. Chaque
// appel passe par `settleAction` ; un échec affiche son message dans la feuille, qui reste ouverte, saisie gardée.
// Après un `await`, les mises à jour reviennent dans `startTransition` (gotchas). Échap dans le champ en ligne
// annule le renommage seulement (stopPropagation : sinon il ferme toute la feuille).
// raccourci: le champ de renommage prend le focus au rendu (`autoFocus`) — sur iPhone le clavier peut ne pas
// s'ouvrir tout seul (focus hors geste, gotchas) ; un tap sur le champ l'ouvre. Relais synchrone si Antoine le juge gênant.
import { Pencil, Tag, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, useTransition } from "react";

import { settleAction } from "@/lib/settle-action";

import { ListSheet } from "../shopping/ListSheet";
import { SavingStatus } from "../shopping/SavingStatus";
import {
  CATEGORY_NAME_LIMIT,
  type CategoryActionOutcome,
  useCategoryMessages,
} from "./use-category-messages";

export type ManagedCategory = {
  id: string;
  /** Libellé déjà résolu (langue de l'interface pour une catégorie de base non renommée). */
  label: string;
  /** « Autre » : jamais supprimable. */
  isOther: boolean;
};

type CategoryManagerProps = {
  kind: "wishlist" | "bucket";
  categories: ManagedCategory[];
  /** Éléments par catégorie, quand l'écran les a déjà (sinon texte de confirmation générique). */
  itemCounts?: Record<string, number>;
  /** Création (sans `id`) ou renommage. */
  save: (input: {
    id?: string;
    name: string;
  }) => Promise<CategoryActionOutcome>;
  remove: (categoryId: string) => Promise<CategoryActionOutcome>;
};

const FIELD_CLASSES =
  "min-h-11 w-full rounded-lg border border-input bg-row px-3.5 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring read-only:opacity-60";
const ICON_BUTTON_CLASSES =
  "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";
const SECONDARY_BUTTON_CLASSES =
  "min-h-11 cursor-pointer rounded-full border border-border bg-secondary px-5 text-body font-semibold text-secondary-foreground disabled:opacity-60";
const PRIMARY_BUTTON_CLASSES =
  "min-h-11 cursor-pointer rounded-full bg-primary px-5 text-body font-semibold text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60";
const DESTRUCTIVE_BUTTON_CLASSES =
  "min-h-11 cursor-pointer rounded-full bg-destructive px-5 text-body font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60";

export function CategoryManager({
  kind,
  categories,
  itemCounts,
  save,
  remove,
}: CategoryManagerProps) {
  const t = useTranslations("categories.manager");
  const { failureOf } = useCategoryMessages();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const errorId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [removing, setRemoving] = useState<string | null>(null);
  const other = categories.find((c) => c.isOther)?.label ?? "";

  function onOpenChange(next: boolean) {
    setIsOpen(next);
    if (!next) {
      setError(null);
      setEditing(null);
      setRemoving(null);
      setNewName("");
    }
  }

  /** Un appel à la fois ; `done` s'exécute seulement si c'est enregistré. */
  function run(call: () => Promise<CategoryActionOutcome>, done: () => void) {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const failure = failureOf(await settleAction(call));
      startTransition(() => {
        if (failure === null) done();
        else setError(failure);
      });
    });
  }

  function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newName.trim();
    if (name === "") return;
    run(
      () => save({ name }),
      () => setNewName(""),
    );
  }

  function rename(
    event: React.FormEvent<HTMLFormElement>,
    category: ManagedCategory,
  ) {
    event.preventDefault();
    const name = (editing?.name ?? "").trim();
    if (name === "" || name === category.label) {
      setEditing(null);
      return;
    }
    run(
      () => save({ id: category.id, name }),
      () => setEditing(null),
    );
  }

  function confirmText(category: ManagedCategory): string {
    const count = itemCounts?.[category.id];
    if (count === undefined) return t("removeConfirmGeneric", { other });
    return kind === "wishlist"
      ? t("removeCount.wishlist", { count, other })
      : t("removeCount.bucket", { count, other });
  }

  const row = (category: ManagedCategory) => {
    if (editing?.id === category.id) {
      return (
        <form
          onSubmit={(event) => rename(event, category)}
          className="flex flex-col gap-2 rounded-lg bg-row p-2"
        >
          <input
            type="text"
            autoFocus
            value={editing.name}
            readOnly={pending}
            maxLength={CATEGORY_NAME_LIMIT}
            autoComplete="off"
            enterKeyHint="done"
            aria-label={t("renameField", { name: category.label })}
            aria-describedby={error !== null ? errorId : undefined}
            onChange={(event) =>
              setEditing({ id: category.id, name: event.target.value })
            }
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                setEditing(null);
              }
            }}
            className={FIELD_CLASSES}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className={SECONDARY_BUTTON_CLASSES}
            >
              {t("cancel")}
            </button>
            <button
              type="submit"
              disabled={pending}
              className={PRIMARY_BUTTON_CLASSES}
            >
              {t("save")}
            </button>
          </div>
        </form>
      );
    }
    if (removing === category.id) {
      return (
        <div className="flex flex-col gap-2 rounded-lg bg-row p-3">
          <p className="text-body text-foreground">{confirmText(category)}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRemoving(null)}
              className={SECONDARY_BUTTON_CLASSES}
            >
              {t("cancel")}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(
                  () => remove(category.id),
                  () => setRemoving(null),
                )
              }
              className={DESTRUCTIVE_BUTTON_CLASSES}
            >
              {t("removeConfirm")}
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-1 rounded-lg bg-row pl-3.5">
        <span className="min-w-0 flex-1 truncate text-body text-foreground">
          {category.label}
        </span>
        <button
          type="button"
          aria-label={t("rename", { name: category.label })}
          onClick={() => {
            setError(null);
            setRemoving(null);
            setEditing({ id: category.id, name: category.label });
          }}
          className={ICON_BUTTON_CLASSES}
        >
          <Pencil aria-hidden="true" className="size-4.5" strokeWidth={2} />
        </button>
        {!category.isOther && (
          <button
            type="button"
            aria-label={t("remove", { name: category.label })}
            onClick={() => {
              setError(null);
              setEditing(null);
              setRemoving(category.id);
            }}
            className={ICON_BUTTON_CLASSES}
          >
            <Trash2
              aria-hidden="true"
              className="size-4.5 text-destructive"
              strokeWidth={2}
            />
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => onOpenChange(true)}
        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 text-small font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Tag aria-hidden="true" className="size-4 shrink-0" strokeWidth={2} />
        {t("open")}
      </button>
      <ListSheet
        open={isOpen}
        onOpenChange={onOpenChange}
        finalFocus={triggerRef}
        title={t("title")}
        description={t("description")}
      >
        <ul aria-label={t("listLabel")} className="flex flex-col gap-1.5">
          {categories.map((category) => (
            <li key={category.id}>{row(category)}</li>
          ))}
        </ul>
        <form onSubmit={create} className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-1.5">
            <span className="text-small font-medium text-muted-foreground">
              {t("newLabel")}
            </span>
            <input
              type="text"
              value={newName}
              readOnly={pending}
              maxLength={CATEGORY_NAME_LIMIT}
              autoComplete="off"
              enterKeyHint="done"
              placeholder={t("newPlaceholder")}
              onChange={(event) => setNewName(event.target.value)}
              className={FIELD_CLASSES}
            />
          </label>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pending}
              className={PRIMARY_BUTTON_CLASSES}
            >
              {t("add")}
            </button>
          </div>
        </form>
        {error !== null && (
          <p
            id={errorId}
            role="alert"
            className="text-small font-medium text-destructive"
          >
            {error}
          </p>
        )}
        <SavingStatus pending={pending} className="block min-h-5" />
      </ListSheet>
    </>
  );
}
