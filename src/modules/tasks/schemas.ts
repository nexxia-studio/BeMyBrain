import { z } from "zod";

import { sideSchema } from "@/modules/core/schemas";

import { TaskError } from "./errors";
import {
  BOARD_CLOSED_DEFAULT_LIMIT,
  CONTEXT_NAME_MAX,
  openStatusCategories,
  statusCategories,
  TAG_NAME_MAX,
  TASK_LIST_DEFAULT_LIMIT,
  TASK_LIST_MAX_LIMIT,
  TASK_NOTES_MAX,
  TASK_QUERY_MAX,
  TASK_TAGS_PER_WRITE_MAX,
  TASK_TITLE_MAX,
} from "./sides";

export {
  openStatusCategories,
  statusCategories,
  type StatusCategory,
} from "./sides";

// Schémas du module tasks : validation des lectures (queries.ts), des écritures (mutations.ts) et des
// paramètres d'actions (actions.ts). `.describe()` en anglais : il devient la description du champ dans le
// JSON Schema d'outil lu par un modèle (unités, formats).
// Titre et nom de tag : `.trim()` ici, car la base ne borne la longueur qu'après `btrim`, qui ne retire que
// les espaces (une tabulation ou un retour à la ligne compterait comme du texte).

export const taskIdSchema = z.uuid().describe("Task id (UUID).");

export const taskTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(TASK_TITLE_MAX)
  .describe(`Task title, 1 to ${TASK_TITLE_MAX} characters.`);

export const taskNotesSchema = z
  .string()
  .max(TASK_NOTES_MAX)
  .describe(`Free-text notes, up to ${TASK_NOTES_MAX} characters.`);

export const tagNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(TAG_NAME_MAX)
  .describe(
    `Tag name, 1 to ${TAG_NAME_MAX} characters, matched case-insensitively.`,
  );

export const statusCategorySchema = z
  .enum(statusCategories)
  .describe(
    "Status category: backlog, unstarted (to do), started (in progress), completed, canceled.",
  );

export const prioritySchema = z
  .number()
  .int()
  .min(0)
  .max(4)
  .describe("Priority: 0 none, 1 urgent, 2 high, 3 medium, 4 low.");

export const dueDateSchema = z.iso
  .date()
  .describe("Due date, local calendar day, format YYYY-MM-DD.");

export const dueTimeSchema = z.iso
  .time({ precision: -1 })
  .describe("Due time, local, 24-hour format HH:MM. Requires a due date.");

/** Filtre client ou catégorie : un uuid, ou `"none"` (sans client, sans catégorie). Un uuid inconnu est ignoré à la lecture. */
const refFilter = (what: "client" | "category") =>
  z
    .union([
      z.literal("none"),
      z.uuid().transform((value) => value.toLowerCase()),
    ])
    .optional()
    .describe(
      `Only tasks of this ${what} (UUID), or "none" for tasks without ${what}. An unknown, archived or other-space ${what} is ignored.`,
    );

/** Nom de client ou de catégorie reçu d'une action : borne large, la résolution (nom exact) se fait dans l'action. */
const REF_NAME_INPUT_MAX = 200;
const refName = () => z.string().trim().min(1).max(REF_NAME_INPUT_MAX);

/** Filtre d'action par NOM (ou `"none"`) ; `.describe()` en dernier sur le schéma externe (gotcha zod 4). */
const refNameFilter = (what: "client" | "category", detail: string) =>
  refName()
    .optional()
    .describe(
      `Only tasks of this ${what}, by its exact name (case and accents ignored, never a prefix), or "none" for tasks without ${what}. ${detail} An unknown or archived ${what} is an error, never ignored.`,
    );

export const listTasksFilterSchema = z.strictObject({
  side: sideSchema
    .optional()
    .describe(
      "Side of life: private (personal life) or pro (work). Omit for both.",
    ),
  contextId: z
    .uuid()
    .transform((value) => value.toLowerCase())
    .optional()
    .describe("Only tasks of this space (UUID). Omit for all spaces."),
  statusCategories: z
    .array(statusCategorySchema)
    .min(1)
    .max(statusCategories.length)
    .default([...openStatusCategories])
    .describe(
      "Status categories to include. Default: backlog, unstarted, started (completed and canceled excluded).",
    ),
  tag: tagNameSchema
    .optional()
    .describe("Only tasks carrying this tag name (case-insensitive)."),
  dueOnOrBefore: dueDateSchema
    .optional()
    .describe(
      "Only tasks due on or before this day, format YYYY-MM-DD. Tasks without a due date are excluded.",
    ),
  clientId: refFilter("client"),
  categoryId: refFilter("category"),
  query: z
    .string()
    .trim()
    .min(1)
    .max(TASK_QUERY_MAX)
    .optional()
    .describe(
      `Text searched in task titles, case-insensitive, 1 to ${TASK_QUERY_MAX} characters. Accents must match.`,
    ),
  topLevelOnly: z
    .boolean()
    .optional()
    .describe(
      "true: only top-level tasks (tasks that are not subtasks), e.g. to pick a parent task. Default false: subtasks are included.",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(TASK_LIST_MAX_LIMIT)
    .default(TASK_LIST_DEFAULT_LIMIT)
    .describe(
      `Maximum number of tasks returned, 1 to ${TASK_LIST_MAX_LIMIT}, default ${TASK_LIST_DEFAULT_LIMIT}.`,
    ),
});

export type ListTasksFilter = z.input<typeof listTasksFilterSchema>;

const closedColumnLimit = (column: "completed" | "canceled") =>
  z
    .number()
    .int()
    .min(1)
    .max(TASK_LIST_MAX_LIMIT)
    .default(BOARD_CLOSED_DEFAULT_LIMIT)
    .describe(
      `Maximum number of cards returned in the ${column} column, most recently closed first, 1 to ${TASK_LIST_MAX_LIMIT}, default ${BOARD_CLOSED_DEFAULT_LIMIT}. The column total always counts every task.`,
    );

/** Lecture du tableau (`listBoard`) : une colonne par catégorie de statut, pour un côté. */
export const boardFilterSchema = z.strictObject({
  side: sideSchema.describe(
    "Side of life shown on the board: private (personal life) or pro (work). Required.",
  ),
  contextId: z
    .uuid()
    .transform((value) => value.toLowerCase())
    .optional()
    .describe("Only tasks of this space (UUID). Omit for all spaces."),
  clientId: refFilter("client"),
  categoryId: refFilter("category"),
  includeSubtasks: z
    .boolean()
    .default(true)
    .describe(
      "true (default): a subtask is a card of its own, in the column of its own status. false: top-level tasks only, in every column and every total.",
    ),
  hideCompletedSubtasks: z
    .boolean()
    .default(false)
    .describe(
      "true: completed subtasks are left out of the completed column and of its total; canceled and open subtasks stay. Default false. No effect when includeSubtasks is false.",
    ),
  completedLimit: closedColumnLimit("completed"),
  canceledLimit: closedColumnLimit("canceled"),
});

export type BoardFilter = z.input<typeof boardFilterSchema>;

/** Lecture des tuiles par côté (`listUpcomingTasks`) : côté obligatoire, espace et limite comme `listTasks`. */
export const upcomingTasksFilterSchema = listTasksFilterSchema
  .pick({ contextId: true, limit: true })
  .extend({ side: sideSchema });
export type UpcomingTasksFilter = z.input<typeof upcomingTasksFilterSchema>;

export const contextNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(CONTEXT_NAME_MAX)
  .describe("Space name, exactly as listed for the side.");

const tagNamesSchema = z
  .array(tagNameSchema)
  .min(1)
  .max(TASK_TAGS_PER_WRITE_MAX);

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

type TagsAndDue = {
  addTags?: string[];
  removeTags?: string[];
  dueDate?: string | null;
  dueTime?: string | null;
};
const noTagInBoth = (v: TagsAndDue) =>
  !(v.addTags ?? []).some((a) =>
    (v.removeTags ?? []).some((r) => sameName(a, r)),
  );
const noTimeWithoutDate = (v: TagsAndDue) =>
  !(v.dueDate === null && typeof v.dueTime === "string");

const createTaskObject = z.strictObject({
  title: taskTitleSchema,
  notes: taskNotesSchema.optional(),
  side: sideSchema
    .optional()
    .describe(
      "Side of life: private (personal life) or pro (work). Required for a top-level task without a space; omit for a subtask (it follows its parent).",
    ),
  context: contextNameSchema
    .optional()
    .describe(
      "Space name, exactly as listed. The task takes the side of the space. Omit for no space, and for a subtask (it follows its parent).",
    ),
  clientId: z
    .uuid()
    .optional()
    .describe(
      "Client id (UUID). The task goes to the client's space, on the pro side; context must be omitted or be that space. Refused on a subtask (it follows its parent).",
    ),
  categoryId: z
    .uuid()
    .optional()
    .describe(
      "Task category id (UUID), from the space of the task. Never inherited by a subtask.",
    ),
  parentId: taskIdSchema
    .optional()
    .describe(
      "Parent task id (UUID) to create a subtask. The parent must be a top-level task. The subtask takes its side and space, and its priority when priority is omitted; tags are not inherited.",
    ),
  statusCategory: statusCategorySchema.optional(),
  priority: prioritySchema
    .optional()
    .describe(
      "Priority: 0 none, 1 urgent, 2 high, 3 medium, 4 low. Omitted: 0 for a top-level task, the parent's priority for a subtask (copied once at creation). Pass 0 to create a subtask with no priority.",
    ),
  dueDate: dueDateSchema.optional(),
  dueTime: dueTimeSchema.optional(),
  tags: tagNamesSchema
    .optional()
    .describe(
      `Tag names, up to ${TASK_TAGS_PER_WRITE_MAX}, matched case-insensitively; unknown names are created.`,
    ),
});

const createTaskRule = (v: { dueTime?: string; dueDate?: string }) =>
  v.dueTime === undefined || v.dueDate !== undefined;

export const createTaskInputSchema = createTaskObject.refine(createTaskRule);

// Le registre n'expose ni clientId ni categoryId (uuid) : un modèle désigne le client et la catégorie par leur
// NOM, résolu dans l'action (spec todo-pro, « Registre d'actions »).
export const createTaskActionSchema = createTaskObject
  .omit({ clientId: true, categoryId: true })
  .extend({
    client: refName()
      .optional()
      .describe(
        "Client name, exactly as listed by clients.list (case and accents ignored, never a prefix). The task goes to the client's space, on the pro side; context must be omitted or be that space. Refused on a subtask (it follows its parent).",
      ),
    category: refName()
      .optional()
      .describe(
        "Task category name, exactly as listed by tasks.listCategories, looked up in the space of the task (the client's space, the space named by context, or the parent's space). Never inherited by a subtask.",
      ),
  })
  .refine(createTaskRule);

export type CreateTaskInput = z.input<typeof createTaskInputSchema>;

const updateTaskObject = z.strictObject({
  taskId: taskIdSchema,
  title: taskTitleSchema.optional(),
  notes: taskNotesSchema
    .nullable()
    .optional()
    .describe(
      `Free-text notes, up to ${TASK_NOTES_MAX} characters; null clears them.`,
    ),
  side: sideSchema
    .optional()
    .describe(
      "New side: private or pro. Without a space, the task leaves its current space. Refused on a subtask.",
    ),
  context: contextNameSchema
    .nullable()
    .optional()
    .describe(
      "New space name, exactly as listed; the task takes the side of the space. null removes the space. Refused on a subtask.",
    ),
  clientId: z
    .uuid()
    .nullable()
    .optional()
    .describe(
      "Client id (UUID); null removes the client. A client of another space moves the task and its subtasks to that space and clears their categories. Refused on a subtask.",
    ),
  categoryId: z
    .uuid()
    .nullable()
    .optional()
    .describe(
      "Task category id (UUID), from the space of the task; null removes the category.",
    ),
  statusCategory: statusCategorySchema.optional(),
  priority: prioritySchema.optional(),
  dueDate: dueDateSchema
    .nullable()
    .optional()
    .describe(
      "Due date, local calendar day, format YYYY-MM-DD; null removes the due date and time.",
    ),
  dueTime: dueTimeSchema
    .nullable()
    .optional()
    .describe(
      "Due time, local, 24-hour format HH:MM; requires a due date. null removes the time.",
    ),
  addTags: tagNamesSchema
    .optional()
    .describe(
      `Tag names to add, up to ${TASK_TAGS_PER_WRITE_MAX}, case-insensitive; existing tags are kept, unknown names are created.`,
    ),
  removeTags: tagNamesSchema
    .optional()
    .describe(
      `Tag names to remove from this task, up to ${TASK_TAGS_PER_WRITE_MAX}, case-insensitive; a name the task does not carry is ignored.`,
    ),
});

export const updateTaskInputSchema = updateTaskObject
  .refine(noTagInBoth)
  .refine(noTimeWithoutDate);

// Voir createTaskActionSchema : client et catégorie par nom, `null` pour les retirer.
export const updateTaskActionSchema = updateTaskObject
  .omit({ clientId: true, categoryId: true })
  .extend({
    client: refName()
      .nullable()
      .optional()
      .describe(
        "Client name, exactly as listed by clients.list; null removes the client. A client of another space moves the task and its subtasks to that space and clears their categories (categoryCleared: true in the result). Refused on a subtask.",
      ),
    category: refName()
      .nullable()
      .optional()
      .describe(
        "Task category name, exactly as listed by tasks.listCategories, looked up in the space the task will have; null removes the category.",
      ),
  })
  .refine(noTagInBoth)
  .refine(noTimeWithoutDate);

export type UpdateTaskInput = z.input<typeof updateTaskInputSchema>;

const sameId = (a: string | undefined, b: string | undefined) =>
  a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase();

export const moveTaskInputSchema = z
  .strictObject({
    taskId: taskIdSchema.describe(
      "Id (UUID) of the task or subtask to move on the board. A subtask moves like a task; its parent is not changed.",
    ),
    statusCategory: statusCategorySchema.describe(
      "Target column: backlog, unstarted (to do), started (in progress), completed, canceled. May be the current one, to reorder only. In completed and canceled the position is ignored.",
    ),
    beforeId: taskIdSchema
      .optional()
      .describe(
        "Id (UUID) of the card that must end up just above the moved task in the target column. Omit both beforeId and afterId to put the task at the top of the column. Must differ from taskId and afterId.",
      ),
    afterId: taskIdSchema
      .optional()
      .describe(
        "Id (UUID) of the card that must end up just below the moved task in the target column. Used only when beforeId is omitted or no longer in that column. Must differ from taskId and beforeId.",
      ),
  })
  .refine(
    (v) =>
      !sameId(v.beforeId, v.afterId) &&
      !sameId(v.beforeId, v.taskId) &&
      !sameId(v.afterId, v.taskId),
  );

export type MoveTaskInput = z.input<typeof moveTaskInputSchema>;

export const setTaskParentInputSchema = z.strictObject({
  taskId: taskIdSchema.describe(
    "Id (UUID) of the active task to attach, move to another parent, or detach. To be attached it must have no subtasks: active subtasks are refused with has_subtasks (detach them first), subtasks left in the trash with has_trashed_subtasks (restore each one with tasks.restore, then detach it; the trash cannot be emptied).",
  ),
  parentId: taskIdSchema
    .nullable()
    .describe(
      "Id (UUID) of the new parent: an active top-level task on the same side, different from taskId. The task takes the space of the parent and loses its space when the parent has none; its status, position, priority, tags and relations are kept. null detaches the task: it becomes a top-level task and keeps its side and current space (detaching does not give a previous space back).",
    ),
});

export type SetTaskParentInput = z.input<typeof setTaskParentInputSchema>;

/** Types de relation à l'entrée ; la base n'en range que deux (`blocks` orienté, `related` symétrique). */
export const taskRelationKinds = ["blocks", "blocked_by", "related"] as const;

export const taskRelationInputSchema = z.strictObject({
  taskId: taskIdSchema.describe(
    "Id (UUID) of the active task the relation is read from. The result is the detail of this task.",
  ),
  kind: z
    .enum(taskRelationKinds)
    .describe(
      "Relation type, read from taskId to otherTaskId: blocks (taskId blocks otherTaskId), blocked_by (taskId is blocked by otherTaskId), related (symmetric link, the order of the two ids does not matter). blocked_by from A to B is the same relation as blocks from B to A.",
    ),
  otherTaskId: taskIdSchema.describe(
    "Id (UUID) of the other task: active, on the same side (private or pro) as taskId, and different from taskId. It may be a subtask, or the parent of taskId.",
  ),
});

export type TaskRelationInput = z.input<typeof taskRelationInputSchema>;

/** Valide une entrée ; refus → TaskError("invalid_params"), sans la valeur reçue (pas de ZodError masquée par withUserDb). */
export function parseTaskInput<S extends z.ZodType>(
  schema: S,
  value: unknown,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw new TaskError("invalid_params");
  return result.data;
}

// Catégories de tâches : entrées strictes (un champ inconnu, workspaceId compris, est refusé).

export const CATEGORY_NAME_MAX = 40;

/** Borne large côté schéma ; la règle exacte (40 caractères après nettoyage) est celle de cleanCategoryName. */
const CATEGORY_NAME_INPUT_MAX = 400;

/** uuid en minuscules : les comparaisons d'identifiants du module (`===`, ordre des verrous) ne ratent plus sur la casse. */
const lowerUuid = () => z.uuid().transform((s) => s.toLowerCase());

export const categoryIdSchema = lowerUuid();

export const listTaskCategoriesOptionsSchema = z.strictObject({
  contextId: lowerUuid().optional(),
  includeArchived: z.boolean().optional(),
});
export type ListTaskCategoriesOptions = z.input<
  typeof listTaskCategoriesOptionsSchema
>;

/** Création (`contextId`, sans `id`) ou renommage (`id`, sans `contextId` : une catégorie ne change pas d'espace). */
export const saveTaskCategoryInputSchema = z.strictObject({
  id: lowerUuid().optional(),
  contextId: lowerUuid().optional(),
  name: z.string().min(1).max(CATEGORY_NAME_INPUT_MAX),
});
export type SaveTaskCategoryInput = z.input<typeof saveTaskCategoryInputSchema>;

export const moveTaskCategoryInputSchema = z.strictObject({
  id: lowerUuid(),
  direction: z.enum(["up", "down"]),
});
export type MoveTaskCategoryInput = z.input<typeof moveTaskCategoryInputSchema>;

/** Filtre de tasks.list : espace, client et catégorie par leur nom (jamais d'uuid). */
export const listTasksActionSchema = listTasksFilterSchema
  .omit({ contextId: true, clientId: true, categoryId: true })
  .extend({
    context: contextNameSchema
      .optional()
      .describe(
        "Only tasks of this space, by its name exactly as listed. Omit for all spaces.",
      ),
    client: refNameFilter(
      "client",
      "A parent client includes the tasks of its brands.",
    ),
    category: refNameFilter(
      "category",
      "Looked up in the space of the context or of the client; without them, in all Pro spaces (context_required when several spaces have this name).",
    ),
  });

/** Filtre de tasks.listBoard : `contextId` (uuid de l'écran, voir actions.ts) et client, catégorie par nom. */
export const boardActionSchema = boardFilterSchema
  .omit({ clientId: true, categoryId: true })
  .extend({
    client: refNameFilter(
      "client",
      "A parent client includes the tasks of its brands.",
    ),
    category: refNameFilter(
      "category",
      "Looked up in the space of contextId or of the client; without them, in all Pro spaces (context_required when several spaces have this name).",
    ),
  });
