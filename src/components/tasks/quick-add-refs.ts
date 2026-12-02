// Règles de l'ajout rapide pour le client, la catégorie et l'espace (spec todo-pro, « Effets sur le côté et
// l'espace »). Pures, sans React ni zod : importables par un composant client. Chaque règle rend le nouveau
// brouillon et les messages à afficher (jamais de texte : le composant les traduit).
import type { Side } from "@/modules/core/schemas";

/** Client proposé par la pastille (forme de `clients.list`, sans archivés). Noms saisis, jamais traduits. */
export type ClientOption = {
  id: string;
  name: string;
  contextId: string;
  /** Nom de l'espace du client. */
  context: string;
  parentId: string | null;
  parentName: string | null;
};

/** Catégorie proposée par la pastille (forme de `tasks.listCategories`, sans archivées). */
export type CategoryOption = {
  id: string;
  name: string;
  contextId: string;
  context: string;
};

/** Ce que l'ajout rapide enverra : côté, espace, client, catégorie. */
export type Draft = {
  side: Side;
  contextId: string | null;
  client: ClientOption | null;
  category: CategoryOption | null;
};

export type Notice =
  | { kind: "proSpace"; space: string }
  | { kind: "categoryRemoved"; space: string }
  | { kind: "clientRemoved"; space: string };

export type Change = { draft: Draft; notices: Notice[] };

/** Espace de la tâche : celui qui est posé, sinon celui du client. */
export function effectiveSpaceId(draft: Draft): string | null {
  return draft.contextId ?? draft.client?.contextId ?? null;
}

export function withClient(draft: Draft, client: ClientOption | null): Change {
  if (client === null)
    return { draft: { ...draft, client: null }, notices: [] };
  const notices: Notice[] = [];
  let category = draft.category;
  if (category && category.contextId !== client.contextId) {
    notices.push({ kind: "categoryRemoved", space: category.context });
    category = null;
  }
  if (draft.side !== "pro" || draft.contextId !== client.contextId) {
    notices.unshift({ kind: "proSpace", space: client.context });
  }
  return {
    draft: { side: "pro", contextId: client.contextId, client, category },
    notices,
  };
}

export function withCategory(
  draft: Draft,
  category: CategoryOption | null,
): Change {
  if (category === null) {
    return { draft: { ...draft, category: null }, notices: [] };
  }
  if (effectiveSpaceId(draft) === null) {
    return {
      draft: { ...draft, side: "pro", contextId: category.contextId, category },
      notices: [{ kind: "proSpace", space: category.context }],
    };
  }
  return { draft: { ...draft, category }, notices: [] };
}

/** Espace changé à la main : client et catégorie d'un autre espace sont retirés. `null` ne retire rien. */
export function withContext(draft: Draft, contextId: string | null): Change {
  const notices: Notice[] = [];
  let { client, category } = draft;
  if (contextId !== null) {
    if (client && client.contextId !== contextId) {
      notices.push({ kind: "clientRemoved", space: client.context });
      client = null;
    }
    if (category && category.contextId !== contextId) {
      notices.push({ kind: "categoryRemoved", space: category.context });
      category = null;
    }
  }
  return { draft: { ...draft, contextId, client, category }, notices };
}

/** Après une création réussie : client et espace gardés, catégorie vidée (décision Q4). */
export function afterAdd(draft: Draft): Draft {
  return { ...draft, category: null };
}
