import { z } from "zod";

import { defineAction } from "@/modules/actions/define";

import type { CategoryKind } from "./base";
import { removeCategory, saveCategory } from "./mutations";
import { listCategoriesOf } from "./queries";

// Actions de catégories (ADR-009), partagées par la wishlist et la bucket list : une fabrique par `kind`,
// qui rend les actions `<kind>.listCategories`, `<kind>.saveCategory` et `<kind>.removeCategory`. Le `kind`
// est posé ici, jamais lu des paramètres (`z.strictObject` le refuse), et `key` n'est pas un paramètre :
// seules les catégories de base (base.ts) en ont une. Canaux : web pour toutes ; l'assistant lit seulement.
// Descriptions sous `actions.<kind>` (clés des messages de chaque liste). Zod reste côté serveur (gotcha CSP).

/** Borne large côté schéma ; la règle exacte (40 caractères nettoyés) est celle de cleanCategoryName. */
const NAME_INPUT_MAX = 400;

const noParams = z.strictObject({});
const saveParams = z.strictObject({
  id: z
    .uuid()
    .optional()
    .describe("Category id (UUID) to rename. Omit it to create a category."),
  name: z
    .string()
    .min(1)
    .max(NAME_INPUT_MAX)
    .nullable()
    .describe(
      "Category name, at most 40 characters once cleaned. null (rename only) gives a built-in category its default name back.",
    ),
});
const removeParams = z.strictObject({
  categoryId: z.uuid().describe("Id (UUID) of the category to delete."),
});

const web = ["web"] as const;
const webAndAssistant = ["web", "assistant"] as const;

function categoryActions(kind: CategoryKind) {
  return [
    defineAction({
      name: `${kind}.listCategories`,
      description: `actions.${kind}.listCategories`,
      params: noParams,
      access: "read",
      channels: webAndAssistant,
      run: (ctx) => listCategoriesOf(ctx.workspaceId, kind, ctx.tx),
    }),
    defineAction({
      name: `${kind}.saveCategory`,
      description: `actions.${kind}.saveCategory`,
      params: saveParams,
      access: "write",
      channels: web,
      run: (ctx, params) =>
        saveCategory(ctx.workspaceId, { ...params, kind }, ctx.tx),
    }),
    defineAction({
      name: `${kind}.removeCategory`,
      description: `actions.${kind}.removeCategory`,
      params: removeParams,
      access: "write",
      channels: web,
      run: (ctx, { categoryId }) =>
        removeCategory(ctx.workspaceId, kind, categoryId, ctx.tx),
    }),
  ] as const;
}

export const wishlistCategoryActions = categoryActions("wishlist");
export const bucketCategoryActions = categoryActions("bucket");
