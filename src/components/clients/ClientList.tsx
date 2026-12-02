"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Réglages > Clients : une tuile de verre par espace Pro, les clients par nom, les marques en retrait sous leur
// parent (liste imbriquée, filet à gauche), le nombre de tâches ouvertes en légende. Toucher une ligne ouvre la
// feuille d'édition ; « Ajouter un client » ouvre celle de création pour l'espace de la tuile. L'interrupteur
// « Archivés » filtre côté écran (la page charge tout) ; un client archivé reste lisible, marqué « archivé ».
// Après une écriture, `router.refresh()` relit la page serveur ; la feuille se ferme.
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, useTransition } from "react";

import type { ClientRow, ClientSpace } from "@/modules/clients/screen";
import { cn } from "@/lib/utils";

import { ClientSheet, type SheetTarget } from "./ClientSheet";
import type { ClientActions } from "./ClientForm";

type ClientListProps = {
  spaces: ClientSpace[];
  actions: ClientActions;
};

const TILE = "glass flex min-w-0 flex-col gap-3 rounded-tile p-tile";
const ROW_BUTTON =
  "flex min-h-11 w-full cursor-pointer flex-col justify-center rounded-lg bg-row px-3.5 py-1.5 text-left outline-none hover:bg-pill-track focus-visible:outline-2 focus-visible:outline-ring";

type Editing =
  | { mode: "create"; spaceId: string }
  | { mode: "edit"; spaceId: string; clientId: string };

export function ClientList({ spaces, actions }: ClientListProps) {
  const t = useTranslations("clients");
  const router = useRouter();
  const [, startTransition] = useTransition();
  const triggerRef = useRef<HTMLElement | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [open, setOpen] = useState(false);
  const allClients = spaces.flatMap((space) => space.clients);

  function openSheet(next: Editing, trigger: HTMLElement) {
    triggerRef.current = trigger;
    setEditing(next);
    setOpen(true);
  }

  function done() {
    setOpen(false);
    startTransition(() => router.refresh());
  }

  // La cible suit les données rechargées ; un client disparu referme la feuille.
  const space = spaces.find((s) => s.id === editing?.spaceId);
  const client =
    editing?.mode === "edit"
      ? space?.clients.find((c) => c.id === editing.clientId)
      : undefined;
  const target: SheetTarget | null =
    space === undefined || editing === null
      ? null
      : editing.mode === "create"
        ? { mode: "create", space }
        : client === undefined
          ? null
          : { mode: "edit", space, client };

  if (spaces.length === 0) {
    return <p className="text-body text-muted-foreground">{t("noSpaces")}</p>;
  }

  return (
    <div className="flex w-full max-w-3xl flex-col gap-grid">
      <ArchivedSwitch checked={showArchived} onChange={setShowArchived} />
      {spaces.map((s) => (
        <SpaceSection
          key={s.id}
          space={s}
          showArchived={showArchived}
          onAdd={(trigger) =>
            openSheet({ mode: "create", spaceId: s.id }, trigger)
          }
          onEdit={(row, trigger) =>
            openSheet(
              { mode: "edit", spaceId: s.id, clientId: row.id },
              trigger,
            )
          }
        />
      ))}
      <ClientSheet
        open={open && target !== null}
        onOpenChange={setOpen}
        target={target}
        clients={allClients}
        actions={actions}
        onDone={done}
        finalFocus={triggerRef}
      />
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
  const t = useTranslations("clients");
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

type SpaceSectionProps = {
  space: ClientSpace;
  showArchived: boolean;
  onAdd: (trigger: HTMLElement) => void;
  onEdit: (row: ClientRow, trigger: HTMLElement) => void;
};

function SpaceSection({
  space,
  showArchived,
  onAdd,
  onEdit,
}: SpaceSectionProps) {
  const t = useTranslations("clients");
  const headingId = useId();
  const visible = space.clients.filter((c) => showArchived || !c.archived);
  const visibleIds = new Set(visible.map((c) => c.id));
  // Une marque dont le parent n'est pas affiché serait perdue : elle se range alors au premier niveau.
  const roots = visible.filter(
    (c) => c.parentId === null || !visibleIds.has(c.parentId),
  );

  const line = (row: ClientRow) => (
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
      <span className="text-small text-muted-foreground">
        {t("openTasks", { count: row.openTaskCount })}
      </span>
    </button>
  );

  return (
    <section aria-labelledby={headingId} className={TILE}>
      <h2 id={headingId} className="font-heading text-title text-foreground">
        {space.name}
      </h2>
      {visible.length === 0 ? (
        <p className="text-body text-muted-foreground">
          {t("empty", { space: space.name })}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {roots.map((root) => {
            const brands = visible.filter((c) => c.parentId === root.id);
            return (
              <li key={root.id} className="flex flex-col gap-1.5">
                {line(root)}
                {brands.length > 0 && (
                  <ul
                    aria-label={t("brandsLabel", { name: root.name })}
                    className="ms-4 flex flex-col gap-1.5 border-s border-border ps-2"
                  >
                    {brands.map((brand) => (
                      <li key={brand.id}>{line(brand)}</li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        aria-describedby={headingId}
        onClick={(event) => onAdd(event.currentTarget)}
        className="min-h-11 cursor-pointer self-start rounded-full border border-border bg-secondary px-5 text-body font-semibold text-secondary-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        {t("add")}
      </button>
    </section>
  );
}
