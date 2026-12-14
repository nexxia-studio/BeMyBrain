import { z } from "zod";

import { defineAction } from "@/modules/actions/define";
import { wishlistCategoryActions } from "@/modules/categories/actions";

import { addItem, removeItem, setItemPurchased, updateItem } from "./mutations";
import { getWishlistItemForUpdate, listWishlistItems } from "./queries";
import { PRIORITIES } from "./schemas";

// Actions du module wishlist (ADR-009). Le workspace et l'utilisateur viennent du contexte, jamais des
// paramètres (`z.strictObject`) ; `kind`, `key`, `imageUrl`, `purchasedAt`, `priceCents` ne sont pas des
// paramètres (le prix s'écrit en euros, `price`). Une action d'écriture = UNE transaction.
// Canaux : web pour toutes ; l'assistant lit (souhaits, catégories) et ajoute seulement (liste blanche, spec
// « Registre d'actions »). L'aperçu d'un lien (`previewLink`) n'est PAS au registre : appel réseau sortant,
// Server Action de l'écran avec limite de débit. `imageUrl` n'est écrite que par `attachImage`
// (service.ts), jamais depuis le registre. Zod reste côté serveur (gotcha CSP).

const web = ["web"] as const;
const webAndAssistant = ["web", "assistant"] as const;

/** Bornes larges côté schéma ; les règles exactes (120 caractères, https ≤ 2048, prix) sont celles du module. */
const TITLE_INPUT_MAX = 400;
const LINK_INPUT_MAX = 4096;
const PRICE_INPUT_MAX = 32;
const BRAND_INPUT_MAX = 200;

const itemId = z.uuid().describe("Wish id (UUID).");
const title = z
  .string()
  .max(TITLE_INPUT_MAX)
  .describe("Wish title, at most 120 characters once cleaned.");
const URL_DOC = "Product link, https:// only, at most 2048 characters.";
const url = z.string().max(LINK_INPUT_MAX);
const PRICE_DOC =
  "Price in euros as text, at most two decimals (e.g. 19,90 or 19.9).";
const price = z.string().max(PRICE_INPUT_MAX);
const BRAND_DOC = "Brand of the item, free text, at most 60 characters.";
const brand = z.string().max(BRAND_INPUT_MAX);
const priority = z
  .enum(PRIORITIES)
  .describe("Priority: high, medium (default) or someday.");
const categoryId = z
  .uuid()
  .describe("Category id (UUID) from wishlist.listCategories.");

const noParams = z.strictObject({});
const addParams = z.strictObject({
  title,
  url: url.nullable().optional().describe(URL_DOC),
  price: price.nullable().optional().describe(PRICE_DOC),
  priority: priority.optional(),
  categoryId: categoryId.optional(),
  brand: brand.nullable().optional().describe(BRAND_DOC),
});
const updateParams = z.strictObject({
  itemId,
  title: title.optional(),
  url: url.nullable().optional().describe(`${URL_DOC} null removes the link.`),
  price: price
    .nullable()
    .optional()
    .describe(`${PRICE_DOC} null removes the price.`),
  priority: priority.optional(),
  categoryId: categoryId.optional(),
  brand: brand
    .nullable()
    .optional()
    .describe(`${BRAND_DOC} null or empty removes the brand.`),
});
const purchasedParams = z.strictObject({
  itemId,
  purchased: z
    .boolean()
    .describe("true to mark as bought, false to put it back on the list."),
});
const idParams = z.strictObject({ itemId });

export const wishlistActions = [
  defineAction({
    name: "wishlist.listItems",
    description: "actions.wishlist.listItems",
    params: noParams,
    access: "read",
    channels: webAndAssistant,
    run: (ctx) => listWishlistItems(ctx.workspaceId, ctx.tx),
  }),
  defineAction({
    name: "wishlist.addItem",
    description: "actions.wishlist.addItem",
    params: addParams,
    access: "write",
    channels: webAndAssistant,
    run: (ctx, params) => addItem(ctx.workspaceId, params, ctx.tx),
  }),
  // Rend aussi si le lien a changé (le lien d'avant est lu sous verrou de ligne, FOR UPDATE, dans la même transaction : exact même sous concurrence) : l'écran relance alors
  // l'aperçu du nouveau lien, hors transaction. Aucune image ici : `updateItem` efface celle de l'ancien lien.
  defineAction({
    name: "wishlist.updateItem",
    description: "actions.wishlist.updateItem",
    params: updateParams,
    access: "write",
    channels: web,
    run: async (ctx, { itemId: id, ...patch }) => {
      const before = await getWishlistItemForUpdate(
        ctx.workspaceId,
        id,
        ctx.tx,
      );
      const item = await updateItem(ctx.workspaceId, id, patch, ctx.tx);
      const linkChanged = item.url !== null && item.url !== before?.url;
      return { item, linkChanged, link: linkChanged ? item.url : null };
    },
  }),
  defineAction({
    name: "wishlist.markPurchased",
    description: "actions.wishlist.markPurchased",
    params: purchasedParams,
    access: "write",
    channels: web,
    run: (ctx, { itemId: id, purchased }) =>
      setItemPurchased(ctx.workspaceId, id, purchased, ctx.tx),
  }),
  defineAction({
    name: "wishlist.removeItem",
    description: "actions.wishlist.removeItem",
    params: idParams,
    access: "write",
    channels: web,
    run: (ctx, { itemId: id }) => removeItem(ctx.workspaceId, id, ctx.tx),
  }),
  ...wishlistCategoryActions,
] as const;
