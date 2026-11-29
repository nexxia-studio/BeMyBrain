import { z } from "zod";

import { defineAction } from "@/modules/actions/define";
import { bucketCategoryActions } from "@/modules/categories/actions";

import { addItem, removeItem, setItemDone, updateItem } from "./mutations";
import { listBucketItems } from "./queries";

// Actions du module bucket (ADR-009). Le workspace et l'utilisateur viennent du contexte, jamais des
// paramètres (`z.strictObject`) ; `kind`, `key`, `doneAt` ne sont pas des paramètres. Une action d'écriture =
// UNE mutation. Canaux : web pour toutes ; l'assistant lit (éléments, catégories) et ajoute seulement
// (liste blanche, spec « Registre d'actions »). Zod reste côté serveur (gotcha CSP).

const web = ["web"] as const;
const webAndAssistant = ["web", "assistant"] as const;

/** Bornes larges côté schéma ; les règles exactes (120 caractères, date réelle) sont celles du module. */
const TITLE_INPUT_MAX = 400;

const itemId = z.uuid().describe("Bucket list item id (UUID).");
const title = z
  .string()
  .max(TITLE_INPUT_MAX)
  .describe("Item title, at most 120 characters once cleaned.");
const categoryId = z
  .uuid()
  .describe("Category id (UUID) from bucket.listCategories.");
const DUE_ON_DOC = "Target day as YYYY-MM-DD (past or future).";
const dueOn = z.string().max(32);

const noParams = z.strictObject({});
const addParams = z.strictObject({
  title,
  categoryId: categoryId.optional(),
  dueOn: dueOn.optional().describe(DUE_ON_DOC),
});
const updateParams = z.strictObject({
  itemId,
  title: title.optional(),
  categoryId: categoryId.optional(),
  dueOn: dueOn
    .nullable()
    .optional()
    .describe(`${DUE_ON_DOC} null removes the date.`),
});
const doneParams = z.strictObject({
  itemId,
  done: z.boolean().describe("true to mark done, false to put it back."),
});
const idParams = z.strictObject({ itemId });

export const bucketActions = [
  defineAction({
    name: "bucket.listItems",
    description: "actions.bucket.listItems",
    params: noParams,
    access: "read",
    channels: webAndAssistant,
    run: (ctx) => listBucketItems(ctx.workspaceId, ctx.tx),
  }),
  defineAction({
    name: "bucket.addItem",
    description: "actions.bucket.addItem",
    params: addParams,
    access: "write",
    channels: webAndAssistant,
    run: (ctx, params) => addItem(ctx.workspaceId, params, ctx.tx),
  }),
  defineAction({
    name: "bucket.updateItem",
    description: "actions.bucket.updateItem",
    params: updateParams,
    access: "write",
    channels: web,
    run: (ctx, { itemId: id, ...patch }) =>
      updateItem(ctx.workspaceId, id, patch, ctx.tx),
  }),
  defineAction({
    name: "bucket.markDone",
    description: "actions.bucket.markDone",
    params: doneParams,
    access: "write",
    channels: web,
    run: (ctx, { itemId: id, done }) =>
      setItemDone(ctx.workspaceId, id, done, ctx.tx),
  }),
  defineAction({
    name: "bucket.removeItem",
    description: "actions.bucket.removeItem",
    params: idParams,
    access: "write",
    channels: web,
    run: (ctx, { itemId: id }) => removeItem(ctx.workspaceId, id, ctx.tx),
  }),
  ...bucketCategoryActions,
] as const;
