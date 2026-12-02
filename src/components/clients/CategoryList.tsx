"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Réglages > Catégories : un segment par espace Pro (pilule de verre, comme les segments des listes), puis une
// tuile de verre avec les catégories dans l'ordre. Toucher une ligne ouvre la feuille de renommage ; « … » porte
// Monter / Descendre / Archiver (Désarchiver sur une archivée). L'interrupteur « Archivées » montre les archivées
// en bas (la page charge tout, le filtre est côté écran). Espace sans aucune catégorie : écran vide avec
// « Créer les catégories de départ » (Nexxia et Trustup seulement, `hasStarterCategories`) et « Ajouter une
// catégorie ». Après une écriture, `router.refresh()` relit la page serveur.
// Les erreurs d'un menu s'affichent dans la tuile (`role="alert"`), codes traduits par `tasks.errors.*`.
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, useTransition } from "react";

import { settleAction } from "@/lib/settle-action";
import { cn } from "@/lib/utils";
import type { CategorySpace } from "@/modules/tasks/categories-screen";
import type { TaskCategory } from "@/modules/tasks/queries";
import { hasStarterCategories } from "@/modules/tasks/starter-list";
import type { TaskErrorCode } from "@/modules/tasks/errors";

import type { ScreenActionResult } from "../../app/(app)/screen-action";
import { CategoryRowMenu, type RowCommand } from "./CategoryRowMenu";
import { CategorySheet, type CategorySheetTarget } from "./CategorySheet";

export type CategoryActions = Record<
  "save" | "move" | "archive" | "unarchive" | "createStarter",
  (params: unknown) => Promise<ScreenActionResult<TaskErrorCode>>
>;

type CategoryListProps = {
  spaces: CategorySpace[];
  actions: CategoryActions;
};

const TILE = "glass flex min-w-0 flex-col gap-3 rounded-tile p-tile";
const ROW_BUTTON =
  "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center rounded-lg bg-row px-3.5 py-1.5 text-left outline-none hover:bg-pill-track focus-visible:outline-2 focus-visible:outline-ring";
const SECONDARY_BUTTON =
  "min-h-11 cursor-pointer self-start rounded-full border border-border bg-secondary px-5 text-body font-semibold text-secondary-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60";

type Editing = { mode: "create" } | { mode: "edit"; categoryId: string };

export function CategoryList({ spaces, actions }: CategoryListProps) {
  const t = useTranslations("taskCategories");
  const tErrors = useTranslations("tasks.errors");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const triggerRef = useRef<HTMLElement | null>(null);
  const [activeId, setActiveId] = useState(spaces[0]?.id ?? null);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (spaces.length === 0) {
    return <p className="text-body text-muted-foreground">{t("noSpaces")}</p>;
  }

  // Un espace disparu des données rechargées : retour au premier.
  const space = spaces.find((s) => s.id === activeId) ?? spaces[0];
  const allCategories = spaces.flatMap((s) => s.categories);
  const active = space.categories.filter((c) => !c.archived);
  const visible = space.categories.filter((c) => showArchived || !c.archived);

  function openSheet(next: Editing, trigger: HTMLElement) {
    triggerRef.current = trigger;
    setEditing(next);
    setOpen(true);
  }

  function done() {
    setOpen(false);
    startTransition(() => router.refresh());
  }

  /** Un appel à la fois, hors feuille ; l'échec se dit dans la tuile. */
  function run(call: () => ReturnType<CategoryActions["move"]>) {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const outcome = await settleAction(call);
      startTransition(() => {
        if (!outcome.ok) return setError(t("notSaved"));
        const value = outcome.value;
        if (value.ok) return router.refresh();
        const code = value.code;
        setError(
          code !== undefined && tErrors.has(code)
            ? tErrors(code)
            : t("notSaved"),
        );
      });
    });
  }

  function command(category: TaskCategory, which: RowCommand) {
    if (which === "up" || which === "down")
      return run(() => actions.move({ id: category.id, direction: which }));
    if (which === "archive")
      return run(() => actions.archive({ id: category.id }));
    return run(() => actions.unarchive({ id: category.id }));
  }

  const category =
    editing?.mode === "edit"
      ? space.categories.find((c) => c.id === editing.categoryId)
      : undefined;
  const target: CategorySheetTarget | null =
    editing === null
      ? null
      : editing.mode === "create"
        ? { mode: "create", space }
        : category === undefined
          ? null
          : { mode: "edit", space, category };

  return (
    <div className="flex w-full max-w-3xl flex-col gap-grid">
      {spaces.length > 1 && (
        <SpaceSegments
          spaces={spaces}
          activeId={space.id}
          onSelect={(id) => {
            setActiveId(id);
            setError(null);
          }}
        />
      )}
      <ArchivedSwitch checked={showArchived} onChange={setShowArchived} />
      <SpaceTile
        space={space}
        visible={visible}
        activeIds={active.map((c) => c.id)}
        error={error}
        pending={pending}
        onAdd={(trigger) => openSheet({ mode: "create" }, trigger)}
        onEdit={(row, trigger) =>
          openSheet({ mode: "edit", categoryId: row.id }, trigger)
        }
        onCommand={command}
        onStarter={() =>
          run(() => actions.createStarter({ context: space.name }))
        }
      />
      <CategorySheet
        open={open && target !== null}
        onOpenChange={setOpen}
        target={target}
        categories={allCategories}
        actions={actions}
        onDone={done}
        finalFocus={triggerRef}
      />
    </div>
  );
}

function SpaceSegments({
  spaces,
  activeId,
  onSelect,
}: {
  spaces: CategorySpace[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations("taskCategories");
  return (
    <div
      role="group"
      aria-label={t("spacesLabel")}
      className="glass w-full rounded-full"
    >
      <div className="flex gap-1 rounded-full bg-pill-track p-1">
        {spaces.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={s.id === activeId}
            onClick={() => onSelect(s.id)}
            className={cn(
              "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-full px-3 text-small font-semibold outline-none focus-visible:outline-2 focus-visible:outline-ring",
              s.id === activeId
                ? "bg-pill-active text-foreground shadow-raised"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="truncate">{s.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ArchivedSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const t = useTranslations("taskCategories");
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="glass flex min-h-11 cursor-pointer items-center gap-2.5 self-start rounded-full pr-3 pl-4 text-small font-semibold text-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
    >
      {t("archivedToggle")}
      <span
        aria-hidden="true"
        className={cn(
          "flex h-5 w-9 shrink-0 items-center rounded-full",
          checked
            ? "bg-primary p-0.5"
            : "border border-input bg-pill-track p-px",
        )}
      >
        <span
          className={cn(
            "size-4 rounded-full bg-popover shadow-raised",
            checked && "translate-x-4",
          )}
        />
      </span>
    </button>
  );
}

type SpaceTileProps = {
  space: CategorySpace;
  visible: TaskCategory[];
  /** Identifiants des actives, dans l'ordre : première et dernière désactivent Monter et Descendre. */
  activeIds: string[];
  error: string | null;
  pending: boolean;
  onAdd: (trigger: HTMLElement) => void;
  onEdit: (row: TaskCategory, trigger: HTMLElement) => void;
  onCommand: (row: TaskCategory, command: RowCommand) => void;
  onStarter: () => void;
};

function SpaceTile({
  space,
  visible,
  activeIds,
  error,
  pending,
  onAdd,
  onEdit,
  onCommand,
  onStarter,
}: SpaceTileProps) {
  const t = useTranslations("taskCategories");
  const headingId = useId();
  // Aucune catégorie, archivée comprise : seul cas où la liste de départ s'applique (le serveur ne fait rien
  // sinon).
  const bare = space.categories.length === 0;

  return (
    <section aria-labelledby={headingId} className={TILE}>
      <h2 id={headingId} className="font-heading text-title text-foreground">
        {space.name}
      </h2>
      {visible.length === 0 ? (
        <p className="text-body text-muted-foreground">
          {bare
            ? t("empty", { space: space.name })
            : t("emptyActive", { space: space.name })}
        </p>
      ) : (
        <ul
          aria-label={t("listLabel", { space: space.name })}
          className="flex flex-col gap-1.5"
        >
          {visible.map((row) => (
            <li key={row.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={(event) => onEdit(row, event.currentTarget)}
                className={ROW_BUTTON}
              >
                <span
                  className={cn(
                    "truncate text-body",
                    row.archived ? "text-muted-foreground" : "text-foreground",
                  )}
                >
                  {row.name}
                  {row.archived && ` (${t("archivedMark")})`}
                </span>
              </button>
              <CategoryRowMenu
                name={row.name}
                archived={row.archived}
                isFirst={activeIds[0] === row.id}
                isLast={activeIds[activeIds.length - 1] === row.id}
                onCommand={(which) => onCommand(row, which)}
              />
            </li>
          ))}
        </ul>
      )}
      {error !== null && (
        <p role="alert" className="text-small font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {bare && hasStarterCategories(space.name) && (
          <button
            type="button"
            disabled={pending}
            onClick={onStarter}
            className="min-h-11 cursor-pointer rounded-full bg-primary px-5 text-body font-semibold text-primary-foreground outline-none hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60"
          >
            {t("starter")}
          </button>
        )}
        <button
          type="button"
          aria-describedby={headingId}
          onClick={(event) => onAdd(event.currentTarget)}
          className={SECONDARY_BUTTON}
        >
          {t("add")}
        </button>
      </div>
    </section>
  );
}
