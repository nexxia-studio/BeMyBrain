import { z } from "zod";

import { defineAction } from "@/modules/actions/define";
import type { ActionContext } from "@/modules/actions/types";
import {
  findContextByLooseName,
  listAllContexts,
} from "@/modules/core/queries";

import { ClientsError } from "./errors";
import {
  archiveClient,
  createClient,
  renameClient,
  setClientParent,
  unarchiveClient,
} from "./mutations";
import {
  findClientByName,
  listClients,
  listRecentClients,
  type Client,
} from "./queries";

// Actions du module clients (ADR-009, spec todo-pro « Registre d'actions »). Lectures : web et assistant.
// Toute écriture : web seulement (l'assistant crée des tâches avec un client existant, il n'en écrit pas, Q8).
// Un client parent et un espace se désignent par leur NOM, casse et accents ignorés, jamais un préfixe ; les
// `id` de clients.update, clients.archive et clients.unarchive viennent de clients.list. Les erreurs sont des
// codes fixes sans le nom reçu (règle Sentry). Zod reste côté serveur (gotcha CSP).
// Une écriture = UNE mutation, sauf clients.update, qui range le parent avant le renommage : le verrou du
// parent se prend avant celui de la marque (ordre de lockClient), et le renommage ne verrouille que la ligne
// déjà verrouillée.

const web = ["web"] as const;
const webAndAssistant = ["web", "assistant"] as const;

const noParams = z.strictObject({});
const clientIdParams = z.strictObject({
  id: z.uuid().describe("Id (UUID) of the client, from clients.list."),
});

/** Nom de client en entrée : borne large, la règle exacte (80 caractères nettoyés) est celle de la mutation. */
const nameInput = () => z.string().min(1).max(400);
const refName = () => z.string().trim().min(1).max(200);

/** Espace par son nom ; `context_not_found` s'il n'existe pas. */
async function requireContext(ctx: ActionContext, name: string) {
  const found = await findContextByLooseName(
    ctx.workspaceId,
    name,
    ctx.tx,
    "pro",
  );
  if (!found) throw new ClientsError("context_not_found");
  return found;
}

/** Client parent par son nom : `client_not_found` s'il n'existe pas (un archivé est refusé par la mutation). */
async function requireParent(ctx: ActionContext, name: string) {
  const found = await findClientByName(ctx.workspaceId, name, ctx.tx);
  if (!found) throw new ClientsError("client_not_found");
  return found;
}

async function contextNames(ctx: ActionContext) {
  const spaces = await listAllContexts(ctx.workspaceId, ctx.tx);
  return new Map(spaces.map((space) => [space.id, space.name]));
}

export const listClientsAction = defineAction({
  name: "clients.list",
  description: "actions.clients.list",
  params: z.strictObject({
    context: refName()
      .optional()
      .describe(
        "Only the clients of this space, by its name exactly as listed (case and accents ignored). Omit for all spaces.",
      ),
    includeArchived: z
      .boolean()
      .optional()
      .describe("true: archived clients are listed too. Default false."),
    query: z
      .string()
      .max(200)
      .optional()
      .describe(
        "Text matched against client names, case and accents ignored: the whole name, the start of a word or the start of the name without spaces.",
      ),
  }),
  access: "read",
  channels: webAndAssistant,
  run: async (ctx, { context, includeArchived, query }) => {
    const contextId =
      context === undefined
        ? undefined
        : (await requireContext(ctx, context)).id;
    const [items, names] = await Promise.all([
      listClients(
        ctx.workspaceId,
        { contextId, includeArchived, query },
        ctx.tx,
      ),
      contextNames(ctx),
    ]);
    return items.map((item) => ({
      ...item,
      context: names.get(item.contextId) ?? null,
    }));
  },
});

export const listRecentClientsAction = defineAction({
  name: "clients.listRecent",
  description: "actions.clients.listRecent",
  params: noParams,
  access: "read",
  channels: webAndAssistant,
  run: async (ctx) => {
    const [items, names] = await Promise.all([
      listRecentClients(ctx.workspaceId, ctx.tx),
      contextNames(ctx),
    ]);
    return items.map((item) => ({
      ...item,
      context: names.get(item.contextId) ?? null,
    }));
  },
});

export const createClientAction = defineAction({
  name: "clients.create",
  description: "actions.clients.create",
  params: z
    .strictObject({
      name: nameInput().describe(
        "Client name, at most 80 characters once cleaned. Unique in the workspace, case and accents ignored.",
      ),
      context: refName()
        .optional()
        .describe(
          "Name of the Pro space of the client. Optional when parent is given: a brand takes the space of its parent.",
        ),
      parent: refName()
        .optional()
        .describe(
          "Name of the parent client, to create a brand of it. The parent must be active and must not be a brand itself.",
        ),
    })
    .refine((v) => v.context !== undefined || v.parent !== undefined),
  access: "write",
  channels: web,
  run: async (ctx, { name, context, parent }) =>
    createClient(
      ctx.workspaceId,
      {
        name,
        contextId:
          context === undefined
            ? undefined
            : (await requireContext(ctx, context)).id,
        parentId:
          parent === undefined
            ? undefined
            : (await requireParent(ctx, parent)).id,
      },
      ctx.tx,
    ),
});

export const updateClientAction = defineAction({
  name: "clients.update",
  description: "actions.clients.update",
  params: z
    .strictObject({
      id: z
        .uuid()
        .describe("Id (UUID) of the client to change, from clients.list."),
      name: nameInput()
        .optional()
        .describe("New name, at most 80 characters once cleaned."),
      parent: refName()
        .nullable()
        .optional()
        .describe(
          "Name of the new parent client, in the same space; null detaches the brand from its parent. A client that has brands cannot become a brand.",
        ),
    })
    .refine((v) => v.name !== undefined || v.parent !== undefined),
  access: "write",
  channels: web,
  run: async (ctx, { id, name, parent }) => {
    let result: Client | undefined;
    if (parent !== undefined) {
      result = await setClientParent(
        ctx.workspaceId,
        {
          id,
          parentId:
            parent === null ? null : (await requireParent(ctx, parent)).id,
        },
        ctx.tx,
      );
    }
    if (name !== undefined) {
      result = await renameClient(ctx.workspaceId, { id, name }, ctx.tx);
    }
    // Le schéma garantit au moins un des deux : `result` est posé.
    return result!;
  },
});

export const archiveClientAction = defineAction({
  name: "clients.archive",
  description: "actions.clients.archive",
  params: clientIdParams,
  access: "write",
  channels: web,
  run: (ctx, { id }) => archiveClient(ctx.workspaceId, id, ctx.tx),
});

export const unarchiveClientAction = defineAction({
  name: "clients.unarchive",
  description: "actions.clients.unarchive",
  params: clientIdParams,
  access: "write",
  channels: web,
  run: (ctx, { id }) => unarchiveClient(ctx.workspaceId, id, ctx.tx),
});

export const clientsActions = [
  listClientsAction,
  listRecentClientsAction,
  createClientAction,
  updateClientAction,
  archiveClientAction,
  unarchiveClientAction,
] as const;
