"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Corps commun des pastilles Client et Catégorie de l'ajout rapide : Popover de Base UI (comme `TagsChip`, qui
// a un champ de recherche), ancré au-dessus du tiroir (`chipPositionerProps`). Recherche en tête, « Aucun »
// pour retirer, lignes en sections, lignes « Créer … » en bas.
// Surbrillance (Entrée choisit la ligne active) : première ligne trouvée quand on tape ; JAMAIS une ligne
// « Créer » ni « Aucun » à l'ouverture, seules les flèches y mènent. Pas de lecture au rendu : les données
// sont lues à la première ouverture par `load`.
// Clavier iOS (gotchas) : rien ici ne retire le focus du relais ni du titre ; le focus revient à la pastille
// par `finalFocus` explicite (Base UI le rendrait sinon au dernier élément focalisé avant l'ouverture).
import { Popover } from "@base-ui/react/popover";
import { Check, Plus, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

import {
  chipItemClass,
  chipPopupClass,
  chipPositionerClass,
  chipPositionerProps,
  chipTriggerClass,
} from "./chip-styles";

export type RefRow = {
  key: string;
  /** Nom saisi par l'utilisateur, jamais traduit. */
  label: string;
  /** Complément à droite du nom (espace, parent). */
  detail?: string;
  /** Marque rangée sous son parent. */
  indent?: boolean;
  selected: boolean;
  onPick: () => void;
};

export type RefSection = { key: string; heading?: string; rows: RefRow[] };

export type RefCreate = {
  key: string;
  label: string;
  /** Crée puis choisit ; rend un message d'échec, ou `null` si c'est fait. */
  onCreate: () => Promise<string | null>;
};

export type RefChipTexts = {
  /** Nom accessible de la pastille, valeur comprise. */
  triggerLabel: string;
  /** Texte de la pastille : le nom choisi, sinon le libellé ou « Aucun » selon `emptyLabel`. */
  triggerText: string;
  search: string;
  none: string;
  loading: string;
  loadFailed: string;
  /** « Aucun client « x » » : seulement quand quelque chose est tapé et ne trouve rien. */
  noMatch: (query: string) => string;
  /** Lien « Gérer les clients » / « Gérer les catégories » en bas du menu (Réglages). */
  manage: { label: string; href: string };
};

type RefChipProps = {
  icon: LucideIcon;
  hasValue: boolean;
  disabled: boolean;
  texts: RefChipTexts;
  onClear: () => void;
  /** Lit les données ; `false` si la lecture échoue (la création reste possible). */
  load: () => Promise<boolean>;
  /** Sections et lignes « Créer » pour la recherche tapée (déjà filtrées et classées). */
  build: (query: string) => { sections: RefSection[]; creates: RefCreate[] };
  describedBy?: string;
};

type Known = "idle" | "loading" | "failed" | "loaded";

const NONE_KEY = "none";
// Séparateur typographique, pas un texte traduisible.
const DETAIL_SEPARATOR = "\u00B7";

export function RefChip({
  icon: Icon,
  hasValue,
  disabled,
  texts,
  onClear,
  load,
  build,
  describedBy,
}: RefChipProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [known, setKnown] = useState<Known>("idle");
  const [moved, setMoved] = useState<string | null | undefined>(undefined);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const { sections, creates } = build(query);
  const rows = sections.flatMap((section) => section.rows);
  const typed = query.trim() !== "";
  const flat = [
    ...(typed ? [] : [NONE_KEY]),
    ...rows.map((row) => row.key),
    ...creates.map((create) => create.key),
  ];
  const defaultKey = typed && rows.length > 0 ? rows[0]!.key : null;
  const active =
    moved !== undefined && (moved === null || flat.includes(moved))
      ? moved
      : defaultKey;

  async function loadData() {
    setKnown("loading");
    setKnown((await load()) ? "loaded" : "failed");
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    setMoved(undefined);
    setCreateError(null);
    if (!next) setQuery("");
    if (next && (known === "idle" || known === "failed")) void loadData();
  }

  function close() {
    onOpenChange(false);
  }

  function pickRow(row: RefRow) {
    row.onPick();
    close();
  }

  async function create(item: RefCreate) {
    if (creating) return;
    setCreating(true);
    setCreateError(null);
    const error = await item.onCreate();
    setCreating(false);
    if (error === null) close();
    else setCreateError(error);
  }

  function activate(key: string | null) {
    if (key === null) return;
    if (key === NONE_KEY) {
      onClear();
      close();
      return;
    }
    const row = rows.find((candidate) => candidate.key === key);
    if (row) return pickRow(row);
    const item = creates.find((candidate) => candidate.key === key);
    if (item) void create(item);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      activate(active);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (flat.length === 0) return;
      const at = active === null ? -1 : flat.indexOf(active);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next =
        at === -1
          ? step === 1
            ? 0
            : flat.length - 1
          : (at + step + flat.length) % flat.length;
      setMoved(flat[next]);
    }
  }

  const itemProps = (key: string) => ({
    "data-highlighted": active === key ? "" : undefined,
  });

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger
        ref={triggerRef}
        render={
          <motion.button
            whileTap={{ scale: 0.97 }}
            transition={{ duration: 0.1, ease: "easeOut" }}
          />
        }
        disabled={disabled}
        aria-describedby={describedBy}
        aria-label={texts.triggerLabel}
        className={cn(
          chipTriggerClass,
          hasValue ? "text-foreground" : "text-muted-foreground",
        )}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={2} />
        <span className="truncate">{texts.triggerText}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          {...chipPositionerProps}
          className={chipPositionerClass}
        >
          <Popover.Popup
            finalFocus={triggerRef}
            className={cn(chipPopupClass, "w-72 max-w-dvw")}
          >
            <div className="px-3 pt-2 pb-1">
              <input
                type="text"
                role="searchbox"
                aria-label={texts.search}
                placeholder={texts.search}
                value={query}
                autoComplete="off"
                enterKeyHint="done"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setMoved(undefined);
                  setCreateError(null);
                }}
                onKeyDown={onKeyDown}
                className="min-h-11 w-full rounded-lg border border-input bg-row px-3 text-base text-foreground"
              />
            </div>
            {known === "loading" && (
              <p className="px-3 py-2 text-small text-muted-foreground">
                {texts.loading}
              </p>
            )}
            {known === "failed" && (
              <p className="px-3 py-2 text-small text-destructive">
                {texts.loadFailed}
              </p>
            )}
            {typed && rows.length === 0 && known === "loaded" && (
              <p className="px-3 py-2 text-small text-muted-foreground">
                {texts.noMatch(query.trim())}
              </p>
            )}
            <ul className="flex flex-col">
              {!typed && (
                <li>
                  <button
                    type="button"
                    onClick={() => activate(NONE_KEY)}
                    className={chipItemClass}
                    {...itemProps(NONE_KEY)}
                  >
                    <span className="flex size-4 shrink-0 items-center">
                      {!hasValue && (
                        <Check
                          aria-hidden="true"
                          className="size-4 text-link"
                          strokeWidth={2}
                        />
                      )}
                    </span>
                    <span className="min-w-0 break-words">{texts.none}</span>
                  </button>
                </li>
              )}
              {sections.map((section) => (
                <li key={section.key} role="presentation">
                  {section.heading && (
                    <p className="px-3 pt-2 pb-1 text-small font-medium text-muted-foreground">
                      {section.heading}
                    </p>
                  )}
                  <ul className="flex flex-col">
                    {section.rows.map((row) => (
                      <li key={row.key}>
                        <button
                          type="button"
                          aria-pressed={row.selected}
                          onClick={() => pickRow(row)}
                          title={
                            row.detail
                              ? [row.label, DETAIL_SEPARATOR, row.detail].join(
                                  " ",
                                )
                              : row.label
                          }
                          className={cn(
                            chipItemClass,
                            "min-h-11",
                            row.indent && "pl-8",
                          )}
                          {...itemProps(row.key)}
                        >
                          <span className="flex size-4 shrink-0 items-center">
                            {row.selected && (
                              <Check
                                aria-hidden="true"
                                className="size-4 text-link"
                                strokeWidth={2}
                              />
                            )}
                          </span>
                          <span className="min-w-0 truncate">
                            {row.label}
                            {row.detail && (
                              <>
                                {" "}
                                <span className="font-normal text-muted-foreground">
                                  {[DETAIL_SEPARATOR, row.detail].join(" ")}
                                </span>
                              </>
                            )}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
              {creates.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => void create(item)}
                    className={chipItemClass}
                    {...itemProps(item.key)}
                  >
                    <Plus
                      aria-hidden="true"
                      className="size-4 shrink-0 text-link"
                      strokeWidth={2}
                    />
                    <span className="min-w-0 break-words">{item.label}</span>
                  </button>
                </li>
              ))}
            </ul>
            <Link
              href={texts.manage.href}
              className="flex min-h-11 items-center rounded-md px-3 text-small font-semibold text-link no-underline hover:text-link-hover"
            >
              {texts.manage.label}
            </Link>
            {createError !== null && (
              <p className="px-3 py-2 text-small text-destructive">
                {createError}
              </p>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
