"use client";

// Curseurs nexxia-design (DESIGN.md § 1, détail) : VARIANCE 3 · MOTION 2 · DENSITY 6.
// Liste de sélection de tâche (parente, relations), spec « Listes de sélection » : recherche par titre dans les
// tâches actives d'un côté, `Autocomplete` de Base UI posé en ligne (aucune dépendance ajoutée). Le contenant
// (popup ou section du détail) appartient à l'appelant : il monte le champ au geste de l'utilisateur et rend le
// focus à son déclencheur quand `onCancel` (Échap) ou `onSelect` est appelé. Si le contenant est un popup sur
// iPhone, le focus du champ doit être posé dans le geste (relais de `QuickAddProvider`, docs/gotchas.md) ;
// monté en ligne dans le panneau, le tap sur le champ ouvre le clavier de lui-même.
// Lecture : `tasks.list` par `runAppAction` (filtrée sur le workspace de la session par le module). Sans
// recherche : tâches ouvertes seulement. Avec recherche : UNE lecture de toutes les catégories, triée ici
// (ouvertes d'abord, puis terminées et annulées, 20 au plus) ; `tasks.list` reste inchangée. Next exécute les
// Server Actions l'une après l'autre : chaque lecture de trop retarde l'écriture qui suit (BRAIN-123). Si la
// lecture sort tronquée, des ouvertes ont pu être coupées : retour aux deux lectures (ouvertes, puis closes),
// la seconde n'étant lancée que si la frappe n'a pas été dépassée entre-temps.
// Le filtrage est celui du serveur (`filter={null}`) ; les exclusions sont retirées ici, la limite des
// lectures est relevée d'autant pour que 20 lignes restent proposées.
import { Autocomplete } from "@base-ui/react/autocomplete";
import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

import { runAppAction } from "@/app/(app)/tasks/actions";
import { settleAction } from "@/lib/settle-action";
import { cn } from "@/lib/utils";
import type { Task } from "@/modules/tasks/queries";
import type { Side } from "@/modules/core/sides";
import {
  openStatusCategories,
  statusCategories,
  TASK_LIST_MAX_LIMIT,
} from "@/modules/tasks/sides";

import { chipItemClass } from "./chip-styles";
import { contextChipClass } from "./context-chip-class";
import { revealInScrollParent } from "./reveal-in-scroll-parent";
import { STATUS_ICONS } from "./status-icons";

export const PICKER_MAX_RESULTS = 20;
const SEARCH_DELAY_MS = 250;
const CLOSED_CATEGORIES = ["completed", "canceled"] as const;

type TaskPickerProps = {
  /** Côté de la tâche ouverte : la liste n'en propose jamais d'autre. */
  side: Side;
  /** La tâche ouverte elle-même et celles à ne pas proposer (déjà reliées par ce type). */
  excludeIds: readonly string[];
  /** Vrai pour une parente : tâches de premier niveau seulement. */
  topLevelOnly?: boolean;
  onSelect: (task: Task) => void;
  /** Échap : l'appelant ferme la liste et rend le focus au déclencheur. */
  onCancel: () => void;
};

type Loaded =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "ready"; tasks: Task[] };

export function TaskPicker({
  side,
  excludeIds,
  topLevelOnly,
  onSelect,
  onCancel,
}: TaskPickerProps) {
  const t = useTranslations("tasks");
  const hintId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  // Une réponse tardive d'une frappe précédente ne remplace jamais la dernière.
  const latest = useRef(0);
  // Les exclusions changent de référence à chaque rendu de l'appelant : lues par la ref, hors des dépendances.
  const excluded = useRef(excludeIds);
  useEffect(() => {
    excluded.current = excludeIds;
  });

  useEffect(() => {
    const request = ++latest.current;
    const search = query.trim();
    const run = async () => {
      // Recherche : jusqu'au plafond pour que la lecture unique contienne les ouvertes comme les closes.
      const limit = Math.min(
        TASK_LIST_MAX_LIMIT,
        (search === "" ? PICKER_MAX_RESULTS : TASK_LIST_MAX_LIMIT) +
          excluded.current.length,
      );
      const read = async (categories?: readonly string[]) => {
        const settled = await settleAction(() =>
          runAppAction("tasks.list", {
            side,
            limit,
            ...(search === "" ? {} : { query: search }),
            ...(categories === undefined
              ? {}
              : { statusCategories: categories }),
            ...(topLevelOnly === true ? { topLevelOnly: true } : {}),
          }),
        );
        if (!settled.ok || !settled.value.ok) return null;
        const result = settled.value.result as {
          tasks: Task[];
          truncated?: boolean;
        };
        return {
          truncated: result.truncated === true,
          tasks: result.tasks.filter(
            (task) => !excluded.current.includes(task.id),
          ),
        };
      };
      if (search === "") {
        const open = await read();
        return open === null
          ? ("failed" as const)
          : open.tasks.slice(0, PICKER_MAX_RESULTS);
      }
      // Une seule lecture, toutes catégories, jusqu'au plafond ; ouvertes d'abord, ordre du serveur conservé.
      const all = await read(statusCategories);
      if (all === null) return "failed" as const;
      if (!all.truncated) {
        const isOpen = (task: Task) =>
          (openStatusCategories as readonly string[]).includes(
            task.statusCategory,
          );
        return [
          ...all.tasks.filter(isOpen),
          ...all.tasks.filter((task) => !isOpen(task)),
        ].slice(0, PICKER_MAX_RESULTS);
      }
      // Tronquée : des ouvertes ont pu être coupées, deux lectures comme avant.
      const open = await read(openStatusCategories);
      if (open === null) return "failed" as const;
      let found = open.tasks.slice(0, PICKER_MAX_RESULTS);
      if (found.length < PICKER_MAX_RESULTS) {
        if (request !== latest.current) return "stale" as const;
        const closed = await read(CLOSED_CATEGORIES);
        if (closed === null) return "failed" as const;
        found = [...found, ...closed.tasks].slice(0, PICKER_MAX_RESULTS);
      }
      return found;
    };
    const timer = setTimeout(
      () => {
        void run().then((outcome) => {
          if (request !== latest.current || outcome === "stale") return;
          setLoaded(
            outcome === "failed"
              ? { state: "failed" }
              : { state: "ready", tasks: outcome },
          );
        });
      },
      query === "" ? 0 : SEARCH_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [query, side, topLevelOnly]);

  // Dans le champ de vision du conteneur défilant du détail : une fois à l'ouverture, une fois à la première
  // arrivée de résultats (la liste prend alors sa hauteur), jamais à chaque frappe. Aucun effet sur le focus.
  const revealed = useRef(false);
  useEffect(() => {
    if (root.current !== null) revealInScrollParent(root.current);
  }, []);
  useEffect(() => {
    if (loaded.state !== "ready" || revealed.current) return;
    revealed.current = true;
    if (root.current !== null) revealInScrollParent(root.current);
  }, [loaded]);

  const items = loaded.state === "ready" ? loaded.tasks : [];
  const status =
    loaded.state === "loading"
      ? t("picker.loading")
      : loaded.state === "failed"
        ? t("picker.failed")
        : items.length === 0
          ? t("picker.empty")
          : "";

  return (
    <div ref={root}>
      <Autocomplete.Root
        open
        inline
        items={items}
        value={query}
        onValueChange={(value, details) => {
          // Choisir une ligne ne réécrit pas la recherche : seule la saisie la change.
          if (
            details.reason === "input-change" ||
            details.reason === "input-clear"
          ) {
            setQuery(value);
            // Pendant le délai de la frappe, ni l'ancien résultat ni l'ancienne erreur.
            setLoaded({ state: "loading" });
          }
        }}
        filter={null}
        itemToStringValue={(task: Task) => task.title}
        autoHighlight="always"
        keepHighlight
      >
        <div className="flex items-center gap-2.5 border-b border-border px-3 focus-within:border-ring">
          <Search
            aria-hidden="true"
            className="size-4.5 shrink-0 text-muted-foreground"
            strokeWidth={2}
          />
          <Autocomplete.Input
            aria-label={t("picker.label")}
            aria-describedby={hintId}
            placeholder={t("picker.placeholder")}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                // Le tiroir du détail (Dialog de Base UI) écoute Échap sur le document : sans cela il se fermerait.
                event.stopPropagation();
                onCancel();
              }
            }}
            // 16 px au moins (`text-base`) : sinon Safari iOS zoome au focus.
            className="min-h-11 w-full bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>
        <Autocomplete.List
          aria-busy={loaded.state === "loading"}
          className="max-h-64 overflow-y-auto overscroll-contain p-1"
        >
          {(task: Task) => (
            <Autocomplete.Item
              key={task.id}
              value={task}
              onClick={() => onSelect(task)}
              className={cn(chipItemClass, "justify-between")}
            >
              <PickerRow task={task} />
            </Autocomplete.Item>
          )}
        </Autocomplete.List>
        {/* Zone de message propre à la liste : Base UI ajoute ses propres `role="status"` (docs/gotchas.md). */}
        <p
          id={hintId}
          role="status"
          data-testid="picker-status"
          className={cn(
            "px-3 py-3 text-small text-muted-foreground",
            status === "" && "sr-only",
          )}
        >
          {status}
        </p>
      </Autocomplete.Root>
    </div>
  );
}

function PickerRow({ task }: { task: Task }) {
  const t = useTranslations("tasks");
  const { icon: Icon, iconClass } = STATUS_ICONS[task.statusCategory];
  return (
    <>
      <span className="flex min-w-0 items-center gap-2.5">
        <Icon
          role="img"
          aria-label={t(`detail.status.${task.statusCategory}`)}
          className={cn("size-4.5 shrink-0", iconClass)}
          strokeWidth={2}
        />
        <span className="min-w-0 truncate">{task.title}</span>
      </span>
      {task.contextName !== null && task.contextColor !== null && (
        <span
          className={cn(
            "max-w-32 shrink-0 truncate",
            contextChipClass(task.contextColor),
          )}
        >
          {task.contextName}
        </span>
      )}
    </>
  );
}
