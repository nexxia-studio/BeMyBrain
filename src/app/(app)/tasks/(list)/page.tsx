// Curseurs nexxia-design (spec todo-unifiee et todo-kanban, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// `/tasks` : titre, filtre d'espace (existant) et sélecteur de vue Liste / Tableau (cookie, liste par défaut) ;
// puis la vue mémorisée, du côté actif et de l'espace filtré ; puis le lien vers la corbeille.
// - Liste (spec todo-unifiee, « Liste ») : interrupteur « Terminées » dans l'en-tête, sections d'échéance. Une
//   colonne à toutes les largeurs (repli sous 768 px sans objet). Côté Pro, interrupteur « Par client » (spec
//   todo-pro, cookie) : une section par client à la place des échéances.
// - Tableau (spec todo-kanban, « Tableau ») : options de sous-tâches au-dessus, puis les colonnes de statut ;
//   repli sous 768 px : une colonne à la fois sous des onglets (`SortableBoard`). Terminée et Annulée : 20 cartes,
//   « Tout voir » par l'adresse (`?done=all`, `?canceled=all`), qui porte la limite au plafond de lecture.
// - Filtres Client et Catégorie (spec todo-pro, Q6 ; côté Pro seulement) : deux menus dans l'en-tête, puces des
//   filtres actifs sur mobile. Ils vivent dans l'adresse (`?client=<id>&category=<id>`) ; la page ne lit ni
//   n'écrit les cookies de côté et d'espace pour eux. L'adresse est validée en uuid ICI (un non-uuid ferait
//   lever `invalid_params` à la lecture) ; un id introuvable, archivé ou d'un autre espace que le filtre
//   d'espace est ignoré sans erreur (la lecture applique la même règle), et `FilterUrlSync` le retire de l'adresse.
// Lecture côté serveur uniquement (aucun zod dans le bundle client), `workspaceId` de la session ;
// « aujourd'hui » dans le fuseau de l'utilisateur.
import { Trash2 } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/shell/PageHeader";
import { TASKS_PATH, TRASH_PATH } from "@/components/shell/nav-items";
import { ActiveFilterChips } from "@/components/tasks/ActiveFilterChips";
import { BoardOptions } from "@/components/tasks/BoardOptions";
import { CategoryFilterMenu } from "@/components/tasks/CategoryFilterMenu";
import { ClientFilterMenu } from "@/components/tasks/ClientFilterMenu";
import { ClientGroupSwitch } from "@/components/tasks/ClientGroupSwitch";
import { CompletedToggle } from "@/components/tasks/CompletedToggle";
import type { EmptyFilter } from "@/components/tasks/empty-filter";
import { FilterUrlSync } from "@/components/tasks/FilterUrlSync";
import {
  CANCELED_PARAM,
  CATEGORY_PARAM,
  CLIENT_PARAM,
  COMPLETED_PARAM,
  DONE_PARAM,
  listQuery,
  listQueryWith,
  NONE_FILTER,
  readFilters,
  SEE_ALL,
} from "@/components/tasks/list-query";
import { type SeeAll, TaskBoard } from "@/components/tasks/TaskBoard";
import { TaskList } from "@/components/tasks/TaskList";
import { ViewSwitch } from "@/components/tasks/ViewSwitch";
import { loadCurrentScope } from "@/lib/context-filter";
import { readBoardOptions, readTasksView } from "@/lib/preferences";
import { requireSessionWithToken } from "@/lib/session";
import { getUserTimeZone, todayIn } from "@/modules/core/time-zone";
import { type FilterRefs, loadFilterRefs } from "@/modules/tasks/filter-load";
import { loadBoard, loadTaskList } from "@/modules/tasks/load";
import {
  BOARD_CLOSED_DEFAULT_LIMIT,
  statusCategories,
  TASK_LIST_MAX_LIMIT,
} from "@/modules/tasks/sides";
import { showContextChip } from "@/modules/tasks/view";

type Search = Record<string, string | string[] | undefined>;

type TasksPageProps = {
  searchParams: Promise<Search>;
};

/** « Tout voir » d'une colonne fermée : état de l'adresse et lien vers l'état inverse, autres paramètres gardés. */
function seeAllOf(search: Search, param: string): SeeAll {
  const expanded = search[param] === SEE_ALL;
  return {
    expanded,
    href: `${TASKS_PATH}${listQueryWith(search, param, expanded ? null : SEE_ALL)}`,
  };
}

const NO_REFS: FilterRefs = { clients: [], categories: [] };

export default async function TasksPage({ searchParams }: TasksPageProps) {
  // Mémoïsées par requête : le layout les a déjà appelées, pas de seconde lecture.
  const [{ session, token }, scope, t, search, view] = await Promise.all([
    requireSessionWithToken(),
    loadCurrentScope(),
    getTranslations("tasks.list"),
    searchParams,
    readTasksView(),
  ]);
  const today = todayIn(getUserTimeZone(), new Date());
  const place = {
    side: scope.side,
    ...(scope.contextId !== null && { contextId: scope.contextId }),
  };
  // Côté Privé : ni menus ni filtres (une adresse qui en porte est ignorée, aucune lecture en plus).
  const pro = scope.side === "pro";
  const refs = pro ? await loadFilterRefs(token, session.workspaceId) : NO_REFS;
  const filters = pro
    ? readFilters(search, {
        clients: refs.clients,
        categories: refs.categories,
        contextId: scope.contextId,
      })
    : { client: null, category: null };
  const inScope = <T extends { contextId: string }>(items: T[]) =>
    scope.contextId === null
      ? items
      : items.filter((item) => item.contextId === scope.contextId);
  const refFilter = {
    ...(filters.client !== null && { clientId: filters.client }),
    ...(filters.category !== null && { categoryId: filters.category }),
  };
  const tFilters = await getTranslations("tasks.filters");
  const clientLabel =
    filters.client === NONE_FILTER
      ? tFilters("client.none")
      : refs.clients.find((c) => c.id === filters.client)?.name;
  const categoryLabel =
    filters.category === NONE_FILTER
      ? tFilters("category.none")
      : refs.categories.find((c) => c.id === filters.category)?.name;
  const clearHref = (param: string) =>
    `${TASKS_PATH}${listQueryWith(search, param, null)}`;
  const emptyFilter: EmptyFilter | null =
    clientLabel !== undefined
      ? {
          text:
            filters.client === NONE_FILTER
              ? tFilters("empty.clientNone")
              : tFilters("empty.client", { name: clientLabel }),
          linkLabel: tFilters("empty.allClients"),
          href: clearHref(CLIENT_PARAM),
        }
      : categoryLabel !== undefined
        ? {
            text:
              filters.category === NONE_FILTER
                ? tFilters("empty.categoryNone")
                : tFilters("empty.category", { name: categoryLabel }),
            linkLabel: tFilters("empty.allCategories"),
            href: clearHref(CATEGORY_PARAM),
          }
        : null;
  const filterMenus = pro ? (
    <>
      <ClientFilterMenu
        clients={inScope(refs.clients)}
        selected={filters.client}
      />
      <CategoryFilterMenu
        categories={inScope(refs.categories)}
        selected={filters.category}
      />
    </>
  ) : undefined;
  // Côté Privé, rien ne monte : changer de côté ne touche pas l'adresse (le filtre revient côté Pro).
  const chips = !pro ? null : (
    <>
      <FilterUrlSync filters={filters} />
      <ActiveFilterChips
        filters={[
          ...(clientLabel !== undefined
            ? [{ param: CLIENT_PARAM, label: clientLabel }]
            : []),
          ...(categoryLabel !== undefined
            ? [{ param: CATEGORY_PARAM, label: categoryLabel }]
            : []),
        ]}
      />
    </>
  );
  const trashLink = (
    <Link
      href={TRASH_PATH}
      className="flex min-h-11 items-center gap-2 self-start text-small font-semibold text-link no-underline hover:text-link-hover"
    >
      <Trash2 aria-hidden="true" className="size-4" strokeWidth={2} />
      {t("trash")}
    </Link>
  );

  if (view === "board") {
    const options = await readBoardOptions();
    const seeAll = {
      completed: seeAllOf(search, DONE_PARAM),
      canceled: seeAllOf(search, CANCELED_PARAM),
    };
    const limit = ({ expanded }: SeeAll) =>
      expanded ? TASK_LIST_MAX_LIMIT : BOARD_CLOSED_DEFAULT_LIMIT;
    const board = await loadBoard(token, session.workspaceId, {
      ...place,
      ...refFilter,
      includeSubtasks: options.subtasks,
      hideCompletedSubtasks: options.hideDoneSubtasks,
      completedLimit: limit(seeAll.completed),
      canceledLimit: limit(seeAll.canceled),
    });

    return (
      <main className="flex flex-1 flex-col gap-grid">
        <PageHeader
          title={t("title")}
          filters={filterMenus}
          actions={<ViewSwitch view={view} />}
        />
        {chips}
        <BoardOptions
          subtasks={options.subtasks}
          hideDoneSubtasks={options.hideDoneSubtasks}
        />
        <TaskBoard
          columns={board.columns}
          today={today}
          showContext={showContextChip(scope)}
          listQuery={listQuery(search)}
          canceledOpen={options.canceledOpen}
          seeAll={seeAll}
          side={scope.side}
          filtered={scope.contextId !== null}
          emptyFilter={emptyFilter}
          scopeKey={[
            scope.side,
            scope.contextId,
            filters.client,
            filters.category,
            options.subtasks,
            options.hideDoneSubtasks,
          ].join(":")}
        />
        {trashLink}
      </main>
    );
  }

  const showCompleted = search[COMPLETED_PARAM] === "1";
  // Côté Privé : le cookie est ignoré (pas de client).
  const groupByClient = pro && (await readBoardOptions()).groupByClient;
  // raccourci: une seule lecture plafonnée à 200 (plafond de tasks.list), sous-tâches sans échéance et
  // terminées comprises — pagination ou lecture par section si une liste dépasse ce volume.
  const list = await loadTaskList(token, session.workspaceId, {
    ...place,
    ...refFilter,
    limit: TASK_LIST_MAX_LIMIT,
    ...(showCompleted && { statusCategories: [...statusCategories] }),
  });

  return (
    <main className="flex flex-1 flex-col gap-grid">
      <PageHeader
        title={t("title")}
        filters={filterMenus}
        actions={
          <>
            <ViewSwitch view={view} />
            {pro && <ClientGroupSwitch checked={groupByClient} />}
            <CompletedToggle
              checked={showCompleted}
              href={`${TASKS_PATH}${listQueryWith(search, COMPLETED_PARAM, showCompleted ? null : "1")}`}
            />
          </>
        }
      />
      {chips}
      <TaskList
        tasks={list.tasks}
        emptyFilter={emptyFilter}
        today={today}
        side={scope.side}
        filtered={scope.contextId !== null}
        showContext={showContextChip(scope)}
        listQuery={listQuery(search)}
        groupByClient={groupByClient}
      />
      {list.truncated && (
        <p className="text-caption text-foreground">
          {t("truncated", { count: TASK_LIST_MAX_LIMIT })}
        </p>
      )}
      {trashLink}
    </main>
  );
}
