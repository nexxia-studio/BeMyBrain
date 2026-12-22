import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import type { UserTx } from "@/db/client";
import { contexts } from "@/db/schema/core";
import { clients, taskCategories } from "@/db/schema/clients";
import { tags, taskRelations, tasks, taskTags } from "@/db/schema/tasks";
import { lookupKey } from "@/modules/core/name-key";
import { findContextByLooseName } from "@/modules/core/queries";
import type { ContextColor } from "@/modules/core/context-colors";
import {
  contextColorSchema,
  sideSchema,
  uuidSchema,
} from "@/modules/core/schemas";
import type { Side } from "@/modules/core/sides";

import { TaskError } from "./errors";
import {
  boardFilterSchema,
  categoryIdSchema,
  contextNameSchema,
  listTaskCategoriesOptionsSchema,
  type ListTaskCategoriesOptions,
  dueDateSchema,
  listTasksFilterSchema,
  openStatusCategories,
  parseTaskInput,
  statusCategories,
  statusCategorySchema,
  upcomingTasksFilterSchema,
  type BoardFilter,
  type ListTasksFilter,
  type StatusCategory,
  type UpcomingTasksFilter,
} from "./schemas";
import { TASK_LIST_MAX_LIMIT } from "./sides";

// Lectures du module tasks (ADR-004) : nommées, typées, réutilisables par l'assistant.
// Chaque fonction prend workspaceId en premier et la transaction de withUserDb (RLS active) en dernier,
// et filtre en plus sur workspaceId (double verrou, ADR-002).
// Corbeille : toutes partent du prédicat isActive ; seule listTrashedTasks lit les tâches à la corbeille.

/** Tâche active (hors corbeille) : seul prédicat de lecture, repris par mutations.ts. */
export const isActive: SQL = isNull(tasks.deletedAt);

/** Client d'une tâche ; `parentName` : nom du parent quand c'est une marque. Un client archivé reste affiché. */
export type TaskClient = {
  id: string;
  name: string;
  parentName: string | null;
  archived: boolean;
};

/** Catégorie d'une tâche. */
export type TaskCategoryRef = { id: string; name: string; archived: boolean };

export type Task = {
  id: string;
  side: Side;
  contextId: string | null;
  /** Nom de l'espace, pour un appelant qui désigne les espaces par leur nom (modèle) ; null sans espace. */
  contextName: string | null;
  /** Pastille de l'espace (DESIGN.md § 2) ; null sans espace. */
  contextColor: ContextColor | null;
  /** Client de la tâche ; null sans client. */
  client: TaskClient | null;
  /** Catégorie de la tâche ; null sans catégorie. */
  category: TaskCategoryRef | null;
  parentId: string | null;
  /** Titre de la parente active ; null pour une tâche de premier niveau. */
  parentTitle: string | null;
  title: string;
  statusCategory: StatusCategory;
  /** 0 aucune, 1 urgente, 2 haute, 3 moyenne, 4 basse. */
  priority: number;
  /** `YYYY-MM-DD`, jour local. */
  dueDate: string | null;
  /** `HH:MM`, heure locale. */
  dueTime: string | null;
  completedAt: Date | null;
  createdAt: Date;
  /** Noms des tags, triés sans tenir compte de la casse. */
  tags: string[];
  /** Sous-tâches actives comptées (annulées exclues) : dénominateur du compteur « n/m ». */
  subtaskTotal: number;
  /** Parmi elles, les terminées : numérateur du compteur. */
  subtaskDone: number;
  /** Sous-tâches actives encore ouvertes (backlog, unstarted, started). */
  subtaskOpen: number;
  /**
   * « Bloquée », dérivé à la lecture : la tâche est active et ouverte, et une tâche active, ouverte et du même
   * côté la bloque. Faux dès que la bloquante est terminée, annulée, à la corbeille ou de l'autre côté.
   */
  blocked: boolean;
};

/** L'autre tâche d'une relation, telle qu'une ligne du détail ou d'une liste de sélection la montre. */
export type TaskRelationItem = {
  /** Identifiant de l'autre tâche. */
  id: string;
  title: string;
  statusCategory: StatusCategory;
  contextName: string | null;
  contextColor: ContextColor | null;
};

/** Relations lues depuis la tâche ; l'autre bout est toujours actif et du même côté, par titre puis identifiant. */
export type TaskRelations = {
  /** Tâches que celle-ci bloque. */
  blocks: TaskRelationItem[];
  /** Tâches qui bloquent celle-ci (lecture inverse de `blocks`). */
  blockedBy: TaskRelationItem[];
  /** « Liée à », symétrique. */
  related: TaskRelationItem[];
};

export type TaskDetail = Task & {
  notes: string | null;
  /** Sous-tâches actives, par date de création. */
  subtasks: Task[];
  relations: TaskRelations;
};

export type TrashedTask = Task & { deletedAt: Date };

export type TaskList = { tasks: Task[]; truncated: boolean };

export type BoardColumn = {
  category: StatusCategory;
  /** Cartes dans l'ordre d'affichage, bornées par le plafond ou la limite de la colonne. */
  tasks: Task[];
  /** Nombre réel de tâches de la colonne dans le périmètre lu (côté, espace, options de sous-tâches). */
  total: number;
  /** Il existe d'autres tâches que celles rendues (`total` > cartes lues). */
  truncated: boolean;
};

/** Tableau : une colonne par catégorie de statut, dans l'ordre de `statusCategories`. */
export type Board = { columns: BoardColumn[] };

export type Tag = { id: string; name: string };

// Titre de la parente, si elle est active et du même workspace. Sous-requêtes corrélées : la ligne externe
// est écrite `tasks.<colonne>` en clair, car Drizzle rend `${tasks.id}` sans le nom de table dans une
// requête sans jointure (`"id"`, ambigu dans la sous-requête, 42702). Tables internes aliasées (p, tt, tg) :
// « tasks » y désigne donc bien la ligne externe.
const parentTitle = sql<string | null>`(
  select p.title from ${tasks} as p
  where p.workspace_id = tasks.workspace_id and p.id = tasks.parent_id and p.deleted_at is null
)`;

// Nom de l'espace de la tâche, borné au workspace de la ligne (même forme que parentTitle).
const contextName = sql<string | null>`(
  select c.name from ${contexts} as c
  where c.workspace_id = tasks.workspace_id and c.id = tasks.context_id
)`;

// Couleur de l'espace de la tâche (même forme que contextName).
const contextColor = sql<string | null>`(
  select c.color from ${contexts} as c
  where c.workspace_id = tasks.workspace_id and c.id = tasks.context_id
)`;

// Client de la tâche et nom de son parent, en un seul objet JSON (workspace borné, par la FK composite et le
// filtre) : une lecture, aucune requête par tâche. Un client archivé est lu aussi.
const clientRef = sql<TaskClient | null>`(
  select json_build_object(
    'id', c.id,
    'name', c.name,
    'parentName', (
      select pc.name from ${clients} as pc
      where pc.workspace_id = c.workspace_id and pc.id = c.parent_id
    ),
    'archived', c.archived_at is not null
  )
  from ${clients} as c
  where c.workspace_id = tasks.workspace_id and c.id = tasks.client_id
)`;

// Catégorie de la tâche, même forme que clientRef.
const categoryRef = sql<TaskCategoryRef | null>`(
  select json_build_object('id', k.id, 'name', k.name, 'archived', k.archived_at is not null)
  from ${taskCategories} as k
  where k.workspace_id = tasks.workspace_id and k.id = tasks.category_id
)`;

// Noms des tags de la tâche (liens et tags du même workspace, par FK composite et par filtre).
const tagNames = sql<string[]>`coalesce((
  select array_agg(tg.name order by lower(tg.name), tg.id)
  from ${taskTags} as tt
  join ${tags} as tg on tg.workspace_id = tt.workspace_id and tg.id = tt.tag_id
  where tt.workspace_id = tasks.workspace_id and tt.task_id = tasks.id
), '{}')`;

// Compteur « n/m » des sous-tâches actives (corbeille exclue), indépendant du filtre et du limit de la lecture.
// Règle du compteur, ici seulement (à valider par Antoine) : une sous-tâche annulée ne compte ni au numérateur
// ni au dénominateur ; « faite » = catégorie completed.
const countedSubtask = sql`s.status_category <> 'canceled'`;
const doneSubtask = sql`s.status_category = 'completed'`;

// Catégories ouvertes, en liste SQL : constantes du module (jamais une saisie), d'où sql.raw.
const openCategoriesSql = sql.raw(
  `(${openStatusCategories.map((category) => `'${category}'`).join(", ")})`,
);

// « Bloquée » : tâche active et ouverte, avec au moins une relation blocks dont la bloquante (b) est active,
// ouverte et du même côté. Workspace filtré des deux côtés de la jointure : une ligne de task_relations ne
// peut désigner qu'une bloquante du workspace de la tâche lue.
const blocked = sql<boolean>`(
  tasks.deleted_at is null and tasks.status_category in ${openCategoriesSql} and exists (
    select 1 from ${taskRelations} as r
    join ${tasks} as b on b.workspace_id = r.workspace_id and b.id = r.from_task_id
    where r.workspace_id = tasks.workspace_id and r.to_task_id = tasks.id and r.kind = 'blocks'
      and b.workspace_id = tasks.workspace_id and b.deleted_at is null
      and b.status_category in ${openCategoriesSql} and b.side = tasks.side
  )
)`;

function subtaskCount(condition: SQL) {
  return sql<number>`(
    select count(*)::int from ${tasks} as s
    where s.workspace_id = tasks.workspace_id and s.parent_id = tasks.id and s.deleted_at is null
      and ${condition}
  )`;
}

const taskColumns = {
  id: tasks.id,
  side: tasks.side,
  contextId: tasks.contextId,
  contextName,
  contextColor,
  client: clientRef,
  category: categoryRef,
  parentId: tasks.parentId,
  parentTitle,
  title: tasks.title,
  statusCategory: tasks.statusCategory,
  priority: tasks.priority,
  dueDate: tasks.dueDate,
  dueTime: tasks.dueTime,
  completedAt: tasks.completedAt,
  createdAt: tasks.createdAt,
  tags: tagNames,
  subtaskTotal: subtaskCount(countedSubtask),
  subtaskDone: subtaskCount(sql`${countedSubtask} and ${doneSubtask}`),
  subtaskOpen: subtaskCount(sql`s.status_category in ${openCategoriesSql}`),
  blocked,
};

// Ligne telle que la base la renvoie : side, statusCategory et contextColor en text.
type TaskRow = Omit<
  Task,
  "side" | "statusCategory" | "contextColor" | "client" | "category"
> & {
  side: string;
  statusCategory: string;
  contextColor: string | null;
  client: TaskClient | string | null;
  category: TaskCategoryRef | string | null;
};

// Un objet JSON arrive déjà décodé du pilote ; une chaîne (autre pilote) est décodée ici.
function fromJson<T>(value: T | string | null): T | null {
  return typeof value === "string" ? (JSON.parse(value) as T) : value;
}

function toTask(row: TaskRow): Task {
  return {
    ...row,
    client: fromJson(row.client),
    category: fromJson(row.category),
    // CHECK tasks_side_check, tasks_status_category_check et contexts_color_check ; validés quand même.
    side: sideSchema.parse(row.side),
    statusCategory: statusCategorySchema.parse(row.statusCategory),
    contextColor:
      row.contextColor === null
        ? null
        : contextColorSchema.parse(row.contextColor),
    // time renvoyé en HH:MM:SS ; les secondes ne sont jamais saisies.
    dueTime: row.dueTime === null ? null : row.dueTime.slice(0, 5),
  };
}

// Échéance (sans échéance en dernier, heure avant « sans heure »), priorité (aucune en dernier), création.
// Repris par mutations.ts (moveTask) : ordre affiché des tâches sans clé d'une colonne du tableau.
export const listOrder = [
  sql`${tasks.dueDate} asc nulls last`,
  sql`${tasks.dueTime} asc nulls last`,
  sql`case when ${tasks.priority} = 0 then 5 else ${tasks.priority} end`,
  asc(tasks.createdAt),
  asc(tasks.id),
];

/** Échappe `\`, `%` et `_` pour un motif ILIKE littéral (échappement `\`, déclaré dans la requête). */
function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, "\\$&")}%`;
}

function workspaceOf(workspaceId: string): string {
  return parseTaskInput(uuidSchema, workspaceId);
}

type RefFilter = {
  clientId?: string;
  categoryId?: string;
  contextId?: string;
};

/**
 * Conditions des filtres client et catégorie (spec todo-pro, « Filtres »). `"none"` : sans client, sans catégorie.
 * Un identifiant introuvable dans le workspace, archivé, ou d'un autre espace que `contextId` (filtre d'espace)
 * est ignoré : aucune condition, aucune erreur. Un parent inclut ses marques (une lecture), archivées comprises :
 * leurs tâches actives restent des tâches du parent. Au plus deux lectures de plus, jamais une par tâche.
 */
async function refConditions(
  workspace: string,
  f: RefFilter,
  tx: UserTx,
): Promise<(SQL | undefined)[]> {
  const conditions: (SQL | undefined)[] = [];
  if (f.clientId === "none") conditions.push(isNull(tasks.clientId));
  else if (f.clientId !== undefined) {
    const rows = await tx
      .select({
        id: clients.id,
        contextId: clients.contextId,
        archivedAt: clients.archivedAt,
      })
      .from(clients)
      .where(
        and(
          eq(clients.workspaceId, workspace),
          or(eq(clients.id, f.clientId), eq(clients.parentId, f.clientId)),
        ),
      );
    const self = rows.find((row) => row.id === f.clientId);
    if (
      self &&
      self.archivedAt === null &&
      (f.contextId === undefined || self.contextId === f.contextId)
    ) {
      conditions.push(
        inArray(
          tasks.clientId,
          rows.map((row) => row.id),
        ),
      );
    }
  }
  if (f.categoryId === "none") conditions.push(isNull(tasks.categoryId));
  else if (f.categoryId !== undefined) {
    const [row] = await tx
      .select({
        contextId: taskCategories.contextId,
        archivedAt: taskCategories.archivedAt,
      })
      .from(taskCategories)
      .where(
        and(
          eq(taskCategories.workspaceId, workspace),
          eq(taskCategories.id, f.categoryId),
        ),
      );
    if (
      row &&
      row.archivedAt === null &&
      (f.contextId === undefined || row.contextId === f.contextId)
    ) {
      conditions.push(eq(tasks.categoryId, f.categoryId));
    }
  }
  return conditions;
}

/**
 * Tâches actives (sous-tâches comprises) filtrées ; terminées et annulées exclues par défaut.
 * `truncated` : il existe d'autres tâches au-delà de `limit`.
 */
export async function listTasks(
  workspaceId: string,
  filter: ListTasksFilter,
  tx: UserTx,
): Promise<TaskList> {
  const workspace = workspaceOf(workspaceId);
  const f = parseTaskInput(listTasksFilterSchema, filter);
  const refs = await refConditions(workspace, f, tx);
  const conditions: (SQL | undefined)[] = [
    eq(tasks.workspaceId, workspace),
    isActive,
    ...refs,
    inArray(tasks.statusCategory, f.statusCategories),
    f.side === undefined ? undefined : eq(tasks.side, f.side),
    f.contextId === undefined ? undefined : eq(tasks.contextId, f.contextId),
    f.dueOnOrBefore === undefined
      ? undefined
      : lte(tasks.dueDate, f.dueOnOrBefore),
    f.topLevelOnly === true ? isNull(tasks.parentId) : undefined,
    f.query === undefined
      ? undefined
      : sql`${tasks.title} ilike ${likeContains(f.query)} escape '\\'`,
    f.tag === undefined
      ? undefined
      : sql`exists (
          select 1 from ${taskTags} as tt
          join ${tags} as tg on tg.workspace_id = tt.workspace_id and tg.id = tt.tag_id
          where tt.workspace_id = tasks.workspace_id and tt.task_id = tasks.id
            and lower(tg.name) = lower(${f.tag})
        )`,
  ];
  const rows = await tx
    .select(taskColumns)
    .from(tasks)
    .where(and(...conditions))
    .orderBy(...listOrder)
    .limit(f.limit + 1);
  return {
    tasks: rows.slice(0, f.limit).map(toTask),
    truncated: rows.length > f.limit,
  };
}

/**
 * Prochaines tâches ouvertes et actives d'un côté (tuiles « To-do privée » / « To-do pro »), espace en option,
 * dans l'ordre de la liste. Une sous-tâche sans échéance n'y est pas une ligne (même règle que la liste) : elle
 * est écartée ici, pour que `limit` lignes sortent même quand ces sous-tâches passeraient devant.
 */
export async function listUpcomingTasks(
  workspaceId: string,
  filter: UpcomingTasksFilter,
  tx: UserTx,
): Promise<Task[]> {
  const workspace = workspaceOf(workspaceId);
  const f = parseTaskInput(upcomingTasksFilterSchema, filter);
  const rows = await tx
    .select(taskColumns)
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, workspace),
        isActive,
        inArray(tasks.statusCategory, [...openStatusCategories]),
        eq(tasks.side, f.side),
        f.contextId === undefined
          ? undefined
          : eq(tasks.contextId, f.contextId),
        or(isNull(tasks.parentId), isNotNull(tasks.dueDate)),
      ),
    )
    .orderBy(...listOrder)
    .limit(f.limit);
  return rows.map(toTask);
}

// Total d'une colonne, porté par chaque ligne : compté avant la limite, dans la même requête que les cartes.
const columnTotal = sql<number>`(count(*) over ())::int`;

/** La ligne sans son total de colonne, qui ne sort pas dans la carte. */
function withoutTotal<T extends { total: number }>(row: T): Omit<T, "total"> {
  const copy: Omit<T, "total"> & { total?: number } = { ...row };
  delete copy.total;
  return copy;
}

/**
 * Tableau d'un côté : une colonne par catégorie, tâches actives seulement, sous-tâches en cartes (avec
 * `parentTitle`) sauf `includeSubtasks: false`. Une requête par colonne, total compris (fenêtre `count(*)
 * over ()`, calculée avant la limite) ; compteurs, tags et « bloquée » par sous-requêtes, comme `listTasks`.
 * - Colonnes ouvertes : clé d'ordre croissante (ordre octet de la colonne, COLLATE "C"), tâches sans clé
 *   ensuite dans l'ordre de la liste ; plafond de `TASK_LIST_MAX_LIMIT` cartes.
 * - Terminée, Annulée : clôture décroissante puis identifiant, `completedLimit` / `canceledLimit` cartes.
 * La clé d'ordre ne sort jamais : l'ordre est celui des tableaux rendus.
 */
export async function listBoard(
  workspaceId: string,
  filter: BoardFilter,
  tx: UserTx,
): Promise<Board> {
  const workspace = workspaceOf(workspaceId);
  const f = parseTaskInput(boardFilterSchema, filter);
  const refs = await refConditions(workspace, f, tx);
  const limits: Record<StatusCategory, number> = {
    backlog: TASK_LIST_MAX_LIMIT,
    unstarted: TASK_LIST_MAX_LIMIT,
    started: TASK_LIST_MAX_LIMIT,
    completed: f.completedLimit,
    canceled: f.canceledLimit,
  };
  const columns: BoardColumn[] = [];
  for (const category of statusCategories) {
    const open = (openStatusCategories as readonly string[]).includes(category);
    const topLevelOnly =
      !f.includeSubtasks ||
      (f.hideCompletedSubtasks && category === "completed");
    const rows = await tx
      .select({ ...taskColumns, total: columnTotal })
      .from(tasks)
      .where(
        and(
          eq(tasks.workspaceId, workspace),
          isActive,
          eq(tasks.statusCategory, category),
          eq(tasks.side, f.side),
          f.contextId === undefined
            ? undefined
            : eq(tasks.contextId, f.contextId),
          topLevelOnly ? isNull(tasks.parentId) : undefined,
          ...refs,
        ),
      )
      .orderBy(
        ...(open
          ? [sql`${tasks.sortKey} asc nulls last`, ...listOrder]
          : [sql`${tasks.completedAt} desc nulls last`, asc(tasks.id)]),
      )
      .limit(limits[category]);
    const total = rows[0]?.total ?? 0;
    columns.push({
      category,
      tasks: rows.map((row) => toTask(withoutTotal(row))),
      total,
      truncated: total > rows.length,
    });
  }
  return { columns };
}

/**
 * Relations d'une tâche active (`side` : son côté), groupées. Une seule requête : la relation est lue par ses
 * deux bouts, l'autre tâche est jointe dans le même workspace, active et du même côté (une relation vers la
 * corbeille ou devenue transversale reste en base, masquée ici).
 */
async function listRelations(
  workspace: string,
  taskId: string,
  side: Side,
  tx: UserTx,
): Promise<TaskRelations> {
  const rows = await tx
    .select({
      kind: taskRelations.kind,
      outgoing: sql<boolean>`${taskRelations.fromTaskId} = ${taskId}`,
      id: tasks.id,
      title: tasks.title,
      statusCategory: tasks.statusCategory,
      contextName,
      contextColor,
    })
    .from(taskRelations)
    .innerJoin(
      tasks,
      and(
        eq(tasks.workspaceId, taskRelations.workspaceId),
        sql`${tasks.id} = case when ${taskRelations.fromTaskId} = ${taskId}
          then ${taskRelations.toTaskId} else ${taskRelations.fromTaskId} end`,
      ),
    )
    .where(
      and(
        eq(taskRelations.workspaceId, workspace),
        or(
          eq(taskRelations.fromTaskId, taskId),
          eq(taskRelations.toTaskId, taskId),
        ),
        eq(tasks.workspaceId, workspace),
        isActive,
        eq(tasks.side, side),
      ),
    )
    .orderBy(asc(tasks.title), asc(tasks.id));
  const relations: TaskRelations = { blocks: [], blockedBy: [], related: [] };
  for (const { kind, outgoing, ...row } of rows) {
    const group =
      kind === "related" ? "related" : outgoing ? "blocks" : "blockedBy";
    relations[group].push({
      ...row,
      statusCategory: statusCategorySchema.parse(row.statusCategory),
      contextColor:
        row.contextColor === null
          ? null
          : contextColorSchema.parse(row.contextColor),
    });
  }
  return relations;
}

/**
 * Une tâche active avec ses notes, ses tags, ses sous-tâches actives et ses relations ; null si absente ou à
 * la corbeille.
 */
export async function getTask(
  workspaceId: string,
  taskId: string,
  tx: UserTx,
): Promise<TaskDetail | null> {
  const workspace = workspaceOf(workspaceId);
  const id = parseTaskInput(uuidSchema, taskId);
  const rows = await tx
    .select({ ...taskColumns, notes: tasks.notes })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, workspace), eq(tasks.id, id), isActive))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const subtasks = await tx
    .select(taskColumns)
    .from(tasks)
    .where(
      and(eq(tasks.workspaceId, workspace), eq(tasks.parentId, id), isActive),
    )
    .orderBy(asc(tasks.createdAt), asc(tasks.id));
  const { notes, ...rest } = row;
  const task = toTask(rest);
  return {
    ...task,
    notes,
    subtasks: subtasks.map(toTask),
    relations: await listRelations(workspace, task.id, task.side, tx),
  };
}

/**
 * Tâches actives non terminées en retard ou dues `today` (jour local `YYYY-MM-DD`, calculé par l'appelant avec
 * `todayIn(getUserTimeZone(), now)`), des deux côtés, sous-tâches comprises.
 */
export async function listDueToday(
  workspaceId: string,
  today: string,
  tx: UserTx,
): Promise<Task[]> {
  const workspace = workspaceOf(workspaceId);
  const day = parseTaskInput(dueDateSchema, today);
  const rows = await tx
    .select(taskColumns)
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, workspace),
        isActive,
        inArray(tasks.statusCategory, [...openStatusCategories]),
        lte(tasks.dueDate, day),
      ),
    )
    .orderBy(...listOrder);
  return rows.map(toTask);
}

/** Corbeille : tâches à la corbeille (sous-tâches comprises), plus récentes d'abord. */
export async function listTrashedTasks(
  workspaceId: string,
  tx: UserTx,
): Promise<TrashedTask[]> {
  const workspace = workspaceOf(workspaceId);
  const rows = await tx
    .select({
      ...taskColumns,
      // Dans la corbeille, la parente est montrée même à la corbeille.
      parentTitle: sql<string | null>`(
        select p.title from ${tasks} as p
        where p.workspace_id = tasks.workspace_id and p.id = tasks.parent_id
      )`,
      // Non nul par le filtre isNotNull ci-dessous ; mapWith garde la conversion en Date de la colonne.
      deletedAt: sql<Date>`${tasks.deletedAt}`.mapWith(tasks.deletedAt),
    })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, workspace), isNotNull(tasks.deletedAt)))
    .orderBy(desc(tasks.deletedAt), asc(tasks.id));
  return rows.map(({ deletedAt, ...row }) => ({ ...toTask(row), deletedAt }));
}

/** Tags du workspace, triés sans tenir compte de la casse. */
export async function listTags(
  workspaceId: string,
  tx: UserTx,
): Promise<Tag[]> {
  const workspace = workspaceOf(workspaceId);
  return tx
    .select({ id: tags.id, name: tags.name })
    .from(tags)
    .where(eq(tags.workspaceId, workspace))
    .orderBy(sql`lower(${tags.name})`, asc(tags.id));
}

/**
 * Espace du workspace désigné par son nom exact (unique dans le workspace, contexts_workspace_name_unique),
 * du côté `side` s'il est donné ; null s'il n'existe pas. Sert à un appelant qui nomme un espace (modèle,
 * `context` des actions) : l'id n'est jamais demandé.
 */
export async function findContextByName(
  workspaceId: string,
  name: string,
  side: Side | undefined,
  tx: UserTx,
): Promise<{ id: string; side: Side } | null> {
  const workspace = workspaceOf(workspaceId);
  const contextName = parseTaskInput(contextNameSchema, name);
  const contextSide =
    side === undefined ? undefined : parseTaskInput(sideSchema, side);
  const rows = await tx
    .select({ id: contexts.id, kind: contexts.kind })
    .from(contexts)
    .where(
      and(
        eq(contexts.workspaceId, workspace),
        eq(contexts.name, contextName),
        contextSide === undefined ? undefined : eq(contexts.kind, contextSide),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (row) return { id: row.id, side: sideSchema.parse(row.kind) };
  // Pas de nom exact : résolution souple (casse, accents, forme compacte, jamais un préfixe), comme tout nom
  // d'espace désigné par un modèle (spec todo-pro, « Registre d'actions »). Le nom exact reste prioritaire.
  const loose = await findContextByLooseName(
    workspace,
    contextName,
    tx,
    contextSide,
  );
  return loose ? { id: loose.id, side: loose.side } : null;
}

// Catégories de tâches (spec todo-pro, « task_categories »). Même contrat que le reste du module : workspaceId
// en premier, transaction de withUserDb en dernier, filtre explicite sur workspaceId en plus de la RLS.
// Ce fichier est chargé par starter-categories.ts, donc par le seed (tsx) : ni `server-only` ni `next/*` ici.

export type TaskCategory = {
  id: string;
  contextId: string;
  name: string;
  /** Ordre dans l'espace, à partir de 0. */
  position: number;
  archived: boolean;
};

export const categoryColumns = {
  id: taskCategories.id,
  contextId: taskCategories.contextId,
  name: taskCategories.name,
  position: taskCategories.position,
  archivedAt: taskCategories.archivedAt,
};

export function toCategory(row: {
  id: string;
  contextId: string;
  name: string;
  position: number;
  archivedAt: Date | null;
}): TaskCategory {
  return {
    id: row.id,
    contextId: row.contextId,
    name: row.name,
    position: row.position,
    archived: row.archivedAt !== null,
  };
}

/** Workspace de la session : un uuid, sinon invalid_params avant toute requête. */
export function parseCategoryWorkspace(workspaceId: unknown): string {
  // Minuscules : le workspace sert de clé au verrou consultatif (lockCategoryOrder).
  return parseTaskInput(uuidSchema, workspaceId).toLowerCase();
}

/** Clé de recherche d'un nom saisi ; une valeur qui n'est pas une chaîne est refusée. */
export function categoryLookupKey(name: unknown): string {
  if (typeof name !== "string") throw new TaskError("invalid_params");
  return lookupKey(name);
}

/**
 * Catégories du workspace dans l'ordre : espaces dans leur ordre, puis `position`. Un espace (`contextId`) ou
 * tous. Archivées exclues par défaut.
 */
export async function listTaskCategories(
  workspaceId: string,
  options: ListTaskCategoriesOptions,
  tx: UserTx,
): Promise<TaskCategory[]> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const { contextId, includeArchived } = parseTaskInput(
    listTaskCategoriesOptionsSchema,
    options,
  );
  const rows = await tx
    .select(categoryColumns)
    .from(taskCategories)
    .innerJoin(
      contexts,
      and(
        eq(contexts.workspaceId, taskCategories.workspaceId),
        eq(contexts.id, taskCategories.contextId),
      ),
    )
    .where(
      and(
        eq(taskCategories.workspaceId, workspace),
        // Sans espace : seulement les espaces pro (une catégorie de Privé n'existe pas en tranche 1, Q2).
        contextId === undefined
          ? eq(contexts.kind, "pro")
          : eq(taskCategories.contextId, contextId),
        includeArchived === true
          ? undefined
          : isNull(taskCategories.archivedAt),
      ),
    )
    .orderBy(
      asc(contexts.position),
      asc(contexts.id),
      asc(taskCategories.position),
      asc(taskCategories.id),
    );
  return rows.map((r) => toCategory(r));
}

/** Catégorie du workspace (archivée comprise) ; null si absente. */
export async function getTaskCategory(
  workspaceId: string,
  id: string,
  tx: UserTx,
): Promise<TaskCategory | null> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const categoryId = parseTaskInput(categoryIdSchema, id);
  const [row] = await tx
    .select(categoryColumns)
    .from(taskCategories)
    .where(
      and(
        eq(taskCategories.workspaceId, workspace),
        eq(taskCategories.id, categoryId),
      ),
    );
  return row ? toCategory(row) : null;
}

/** Catégorie de cet espace dont le nom a la même clé (archivée comprise) : `category_name_taken` en a besoin. */
export async function getTaskCategoryByName(
  workspaceId: string,
  contextId: string,
  name: string,
  tx: UserTx,
): Promise<TaskCategory | null> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const context = parseTaskInput(categoryIdSchema, contextId);
  const key = categoryLookupKey(name);
  const [row] = await tx
    .select(categoryColumns)
    .from(taskCategories)
    .where(
      and(
        eq(taskCategories.workspaceId, workspace),
        eq(taskCategories.contextId, context),
        eq(taskCategories.nameKey, key),
      ),
    );
  return row ? toCategory(row) : null;
}

/** Type et nom d'un espace du workspace ; null si absent (ou invisible pour la RLS). */
export async function getCategoryContext(
  workspaceId: string,
  contextId: string,
  tx: UserTx,
): Promise<{ kind: "private" | "pro"; name: string } | null> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const id = parseTaskInput(categoryIdSchema, contextId);
  const [row] = await tx
    .select({ kind: contexts.kind, name: contexts.name })
    .from(contexts)
    .where(and(eq(contexts.workspaceId, workspace), eq(contexts.id, id)));
  if (!row) return null;
  return { kind: row.kind === "pro" ? "pro" : "private", name: row.name };
}

/** Nombre de catégories d'un espace, archivées comprises. */
export async function countTaskCategories(
  workspaceId: string,
  contextId: string,
  tx: UserTx,
): Promise<number> {
  const workspace = parseCategoryWorkspace(workspaceId);
  const context = parseTaskInput(categoryIdSchema, contextId);
  const rows = await tx
    .select({ id: taskCategories.id })
    .from(taskCategories)
    .where(
      and(
        eq(taskCategories.workspaceId, workspace),
        eq(taskCategories.contextId, context),
      ),
    )
    .limit(1);
  return rows.length;
}
