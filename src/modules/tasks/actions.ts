import { z } from "zod";

import { defineAction } from "@/modules/actions/define";
import type { ActionContext } from "@/modules/actions/types";
import {
  findContextByLooseName,
  listAllContexts,
} from "@/modules/core/queries";
import { getUserTimeZone, todayIn } from "@/modules/core/time-zone";

import {
  archiveTaskCategory,
  moveTaskCategory,
  saveTaskCategory,
  unarchiveTaskCategory,
} from "./categories";
import { TaskError } from "./errors";
import {
  addTaskRelation,
  completeTask,
  createTask,
  moveTask,
  moveTaskToTrash,
  removeTaskRelation,
  restoreTask,
  setTaskParent,
  updateTask,
} from "./mutations";
import {
  findContextByName,
  getTask,
  listBoard,
  listDueToday,
  listTaskCategories,
  listTags,
  listTasks,
  listTrashedTasks,
} from "./queries";
import {
  categoryScopeForCreate,
  categoryScopeForUpdate,
  resolveCategory,
  resolveClient,
  resolveRefFilters,
  type ResolvedClient,
} from "./resolve-refs";
import { createStarterCategories } from "./starter-categories";
import {
  boardActionSchema,
  createTaskActionSchema,
  listTasksActionSchema,
  moveTaskInputSchema,
  setTaskParentInputSchema,
  taskIdSchema,
  taskRelationInputSchema,
  updateTaskActionSchema,
} from "./schemas";

// Actions du module tasks (ADR-009), canaux web et assistant. Le workspace, l'utilisateur et l'origine
// viennent du contexte (session, point d'entrée serveur), jamais des paramètres : `z.strictObject` partout.
// Un espace se désigne par son nom (`context`), résolu dans le workspace de la session : aucun id d'espace
// en paramètre (spec « Identifiants »). Seule exception, voulue par la spec du kanban : `tasks.listBoard`
// prend `contextId`, l'identifiant que l'écran tient déjà ; `listBoard` le filtre dans le workspace de la
// session, l'espace d'un autre workspace rend des colonnes vides, comme un espace inexistant.
// Une action d'écriture = UNE mutation : l'ordre des verrous de mutations.ts ne vaut que par mutation
// (en-tête « Composition »). Ne jamais en enchaîner deux dans la transaction d'une action.

const channels = ["web", "assistant"] as const;

const taskIdParams = z.strictObject({ taskId: taskIdSchema });
const noParams = z.strictObject({});

// Client et catégorie se désignent par leur NOM (jamais un uuid) : la résolution se fait ici, dans la couche
// action (resolve-refs.ts), pas dans zod. Un nom de filtre introuvable est une erreur (client_not_found,
// category_not_found), jamais un filtre ignoré : l'ignorer en silence est réservé aux filtres d'adresse des écrans.

export const listTasksAction = defineAction({
  name: "tasks.list",
  description: "actions.tasks.list",
  params: listTasksActionSchema,
  access: "read",
  channels,
  run: async (ctx, { context, client, category, ...filter }) => {
    let contextId: string | undefined;
    if (context !== undefined) {
      const found = await findContextByName(
        ctx.workspaceId,
        context,
        filter.side,
        ctx.tx,
      );
      if (!found) throw new TaskError("context_not_found");
      contextId = found.id;
    }
    const refs = await resolveRefFilters(
      ctx.workspaceId,
      { client, category, contextId },
      ctx.tx,
    );
    return listTasks(
      ctx.workspaceId,
      { ...filter, contextId, ...refs },
      ctx.tx,
    );
  },
});

export const getTaskAction = defineAction({
  name: "tasks.get",
  description: "actions.tasks.get",
  params: taskIdParams,
  access: "read",
  channels,
  run: async (ctx, { taskId }) => {
    const task = await getTask(ctx.workspaceId, taskId, ctx.tx);
    if (!task) throw new TaskError("not_found");
    return task;
  },
});

export const listDueTodayAction = defineAction({
  name: "tasks.listDueToday",
  description: "actions.tasks.listDueToday",
  params: noParams,
  access: "read",
  channels,
  run: (ctx) =>
    listDueToday(
      ctx.workspaceId,
      todayIn(getUserTimeZone(), new Date()),
      ctx.tx,
    ),
});

export const listTrashAction = defineAction({
  name: "tasks.listTrash",
  description: "actions.tasks.listTrash",
  params: noParams,
  access: "read",
  channels,
  run: (ctx) => listTrashedTasks(ctx.workspaceId, ctx.tx),
});

export const listTagsAction = defineAction({
  name: "tasks.listTags",
  description: "actions.tasks.listTags",
  params: noParams,
  access: "read",
  channels,
  run: (ctx) => listTags(ctx.workspaceId, ctx.tx),
});

export const createTaskAction = defineAction({
  name: "tasks.create",
  description: "actions.tasks.create",
  params: createTaskActionSchema,
  access: "write",
  channels,
  run: async (ctx, { client, category, ...input }) => {
    // Le client d'abord : il fixe l'espace où la catégorie se cherche.
    let resolvedClient: ResolvedClient | undefined;
    const refs: { clientId?: string; categoryId?: string } = {};
    if (client !== undefined) {
      resolvedClient = await resolveClient(ctx.workspaceId, client, ctx.tx);
      refs.clientId = resolvedClient.id;
    }
    if (category !== undefined) {
      const scope = await categoryScopeForCreate(
        ctx.workspaceId,
        {
          client: resolvedClient,
          parentId: input.parentId,
          context: input.context,
          side: input.side,
        },
        ctx.tx,
      );
      refs.categoryId = (
        await resolveCategory(ctx.workspaceId, category, scope, ctx.tx)
      ).id;
    }
    return createTask(
      ctx.workspaceId,
      { ...input, ...refs },
      ctx.origin,
      ctx.tx,
    );
  },
});

export const updateTaskAction = defineAction({
  name: "tasks.update",
  description: "actions.tasks.update",
  params: updateTaskActionSchema,
  access: "write",
  channels,
  run: async (ctx, { client, category, ...input }) => {
    // `null` retire ; un nom se résout ici. Le client d'abord : il fixe l'espace où la catégorie se cherche.
    let resolvedClient: ResolvedClient | undefined;
    const refs: { clientId?: string | null; categoryId?: string | null } = {};
    if (client === null) refs.clientId = null;
    else if (client !== undefined) {
      resolvedClient = await resolveClient(ctx.workspaceId, client, ctx.tx);
      refs.clientId = resolvedClient.id;
    }
    if (category === null) refs.categoryId = null;
    else if (category !== undefined) {
      const scope = await categoryScopeForUpdate(
        ctx.workspaceId,
        {
          taskId: input.taskId,
          client: resolvedClient,
          context: input.context,
          side: input.side,
        },
        ctx.tx,
      );
      refs.categoryId = (
        await resolveCategory(ctx.workspaceId, category, scope, ctx.tx)
      ).id;
    }
    return updateTask(ctx.workspaceId, { ...input, ...refs }, ctx.tx);
  },
});

export const completeTaskAction = defineAction({
  name: "tasks.complete",
  description: "actions.tasks.complete",
  params: taskIdParams,
  access: "write",
  channels,
  run: (ctx, { taskId }) => completeTask(ctx.workspaceId, taskId, ctx.tx),
});

export const moveToTrashAction = defineAction({
  name: "tasks.moveToTrash",
  description: "actions.tasks.moveToTrash",
  params: taskIdParams,
  access: "write",
  channels,
  run: (ctx, { taskId }) => moveTaskToTrash(ctx.workspaceId, taskId, ctx.tx),
});

export const restoreTaskAction = defineAction({
  name: "tasks.restore",
  description: "actions.tasks.restore",
  params: taskIdParams,
  access: "write",
  channels,
  run: (ctx, { taskId }) => restoreTask(ctx.workspaceId, taskId, ctx.tx),
});

// Tableau, parente et relations (todo-kanban). Les règles (même côté, un seul niveau, voisines relues sous
// le verrou d'ordre) sont celles des mutations : les mêmes pour l'écran et pour un assistant.

export const listBoardAction = defineAction({
  name: "tasks.listBoard",
  description: "actions.tasks.listBoard",
  params: boardActionSchema,
  access: "read",
  channels,
  run: async (ctx, { client, category, ...filter }) => {
    const refs = await resolveRefFilters(
      ctx.workspaceId,
      { client, category, contextId: filter.contextId },
      ctx.tx,
    );
    return listBoard(ctx.workspaceId, { ...filter, ...refs }, ctx.tx);
  },
});

export const moveTaskAction = defineAction({
  name: "tasks.move",
  description: "actions.tasks.move",
  params: moveTaskInputSchema,
  access: "write",
  channels,
  run: (ctx, input) => moveTask(ctx.workspaceId, input, ctx.tx),
});

export const setTaskParentAction = defineAction({
  name: "tasks.setParent",
  description: "actions.tasks.setParent",
  params: setTaskParentInputSchema,
  access: "write",
  channels,
  run: (ctx, input) => setTaskParent(ctx.workspaceId, input, ctx.tx),
});

export const addTaskRelationAction = defineAction({
  name: "tasks.addRelation",
  description: "actions.tasks.addRelation",
  params: taskRelationInputSchema,
  access: "write",
  channels,
  run: (ctx, input) => addTaskRelation(ctx.workspaceId, input, ctx.tx),
});

export const removeTaskRelationAction = defineAction({
  name: "tasks.removeRelation",
  description: "actions.tasks.removeRelation",
  params: taskRelationInputSchema,
  access: "write",
  channels,
  run: (ctx, input) => removeTaskRelation(ctx.workspaceId, input, ctx.tx),
});

export const tasksActions = [
  listTasksAction,
  getTaskAction,
  listDueTodayAction,
  listTrashAction,
  listTagsAction,
  createTaskAction,
  updateTaskAction,
  completeTaskAction,
  moveToTrashAction,
  restoreTaskAction,
  moveTaskAction,
  setTaskParentAction,
  addTaskRelationAction,
  removeTaskRelationAction,
  listBoardAction,
] as const;

// Catégories de tâches (todo-pro). Lecture : web et assistant. Toute écriture : web seulement (l'assistant ne
// gère pas les catégories en tranche 1, décision Q8). Un espace se désigne par son NOM, casse et accents
// ignorés, jamais un préfixe ; les ids d'une catégorie (celui de la liste, sans nom ambigu) viennent des lectures.
// Tableau à part : `tasksActions` garde les actions des deux canaux.

const web = ["web"] as const;

const categoryIdParams = z.strictObject({
  id: z
    .uuid()
    .describe("Id (UUID) of the task category, from tasks.listCategories."),
});

const spaceName = () => z.string().trim().min(1).max(200);

/** Espace Pro ou Privé par son nom : `context_not_found` s'il n'existe pas (ou s'il est ambigu). */
async function requireContext(ctx: ActionContext, name: string) {
  const found = await findContextByLooseName(
    ctx.workspaceId,
    name,
    ctx.tx,
    "pro",
  );
  if (!found) throw new TaskError("context_not_found");
  return found;
}

export const listCategoriesAction = defineAction({
  name: "tasks.listCategories",
  description: "actions.tasks.listCategories",
  params: z.strictObject({
    context: spaceName()
      .optional()
      .describe(
        "Only the categories of this space, by its name exactly as listed (case and accents ignored). Omit for the categories of all Pro spaces.",
      ),
    includeArchived: z
      .boolean()
      .optional()
      .describe("true: archived categories are listed too. Default false."),
  }),
  access: "read",
  channels,
  run: async (ctx, { context, includeArchived }) => {
    const contextId =
      context === undefined
        ? undefined
        : (await requireContext(ctx, context)).id;
    const [categories, spaces] = await Promise.all([
      listTaskCategories(
        ctx.workspaceId,
        { contextId, includeArchived },
        ctx.tx,
      ),
      listAllContexts(ctx.workspaceId, ctx.tx),
    ]);
    const names = new Map(spaces.map((space) => [space.id, space.name]));
    return categories.map((category) => ({
      ...category,
      context: names.get(category.contextId) ?? null,
    }));
  },
});

export const saveCategoryAction = defineAction({
  name: "tasks.saveCategory",
  description: "actions.tasks.saveCategory",
  params: z
    .strictObject({
      id: z
        .uuid()
        .optional()
        .describe(
          "Id (UUID) of the category to rename. Omit it, and give context, to create a category.",
        ),
      context: spaceName()
        .optional()
        .describe(
          "Name of the Pro space that receives the new category. Required to create, omitted to rename.",
        ),
      name: z
        .string()
        .min(1)
        .max(400)
        .describe("Category name, at most 40 characters once cleaned."),
    })
    .refine((v) => (v.id === undefined) !== (v.context === undefined)),
  access: "write",
  channels: web,
  run: async (ctx, { id, context, name }) =>
    saveTaskCategory(
      ctx.workspaceId,
      id !== undefined
        ? { id, name }
        : { contextId: (await requireContext(ctx, context!)).id, name },
      ctx.tx,
    ),
});

export const moveCategoryAction = defineAction({
  name: "tasks.moveCategory",
  description: "actions.tasks.moveCategory",
  params: z.strictObject({
    id: z.uuid().describe("Id (UUID) of the task category to move."),
    direction: z
      .enum(["up", "down"])
      .describe(
        "up swaps the category with the previous active one of its space, down with the next. No effect at the end of the list.",
      ),
  }),
  access: "write",
  channels: web,
  run: (ctx, input) => moveTaskCategory(ctx.workspaceId, input, ctx.tx),
});

export const archiveCategoryAction = defineAction({
  name: "tasks.archiveCategory",
  description: "actions.tasks.archiveCategory",
  params: categoryIdParams,
  access: "write",
  channels: web,
  run: (ctx, { id }) => archiveTaskCategory(ctx.workspaceId, id, ctx.tx),
});

export const unarchiveCategoryAction = defineAction({
  name: "tasks.unarchiveCategory",
  description: "actions.tasks.unarchiveCategory",
  params: categoryIdParams,
  access: "write",
  channels: web,
  run: (ctx, { id }) => unarchiveTaskCategory(ctx.workspaceId, id, ctx.tx),
});

export const createStarterCategoriesAction = defineAction({
  name: "tasks.createStarterCategories",
  description: "actions.tasks.createStarterCategories",
  params: z.strictObject({
    context: spaceName().describe(
      "Name of the Pro space that gets its default categories (only the Nexxia and Trustup spaces have a list).",
    ),
  }),
  access: "write",
  channels: web,
  run: async (ctx, { context }) =>
    createStarterCategories(
      ctx.workspaceId,
      (await requireContext(ctx, context)).id,
      ctx.tx,
    ),
});

export const taskCategoryActions = [
  listCategoriesAction,
  saveCategoryAction,
  moveCategoryAction,
  archiveCategoryAction,
  unarchiveCategoryAction,
  createStarterCategoriesAction,
] as const;
