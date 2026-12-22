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
  // Espace de la catégorie déjà celui de la tâche, côté Pro : rien ne change. Sinon (sans espace fixé, côté
  // Privé, ou autre espace) la tâche passe en Pro dans l'espace de la catégorie ; un client d'un autre espace
  // est retiré (`withContext`).
  if (draft.side === "pro" && effectiveSpaceId(draft) === category.contextId) {
    return { draft: { ...draft, category }, notices: [] };
  }
  const moved = withContext(
    { ...draft, side: "pro", category },
    category.contextId,
  );
  return {
    draft: moved.draft,
    notices: [{ kind: "proSpace", space: category.context }, ...moved.notices],
  };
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

/** Espace donné à la syntaxe `@` / `#` : l'espace Pro de la tâche s'il est fixé, sinon `null`. */
export function quickContextId(
  draft: Draft,
  proSpaces: readonly { id: string }[],
): string | null {
  const id = effectiveSpaceId(draft);
  return draft.side === "pro" && proSpaces.some((space) => space.id === id)
    ? id
    : null;
}

/**
 * Pose sur le brouillon ce que le texte a résolu à l'envoi (`resolveQuickInput`). La résolution ne connaît que
 * le texte : la comparaison avec les puces déjà posées se fait ici (`withClient`, `withCategory`).
 */
export function withResolution(
  draft: Draft,
  resolved: {
    client: ClientOption | null;
    category: CategoryOption | null;
    removedCategory: CategoryOption | null;
  },
): Change {
  const { client, category, removedCategory } = resolved;
  let change: Change = client
    ? withClient(draft, client)
    : { draft, notices: [] };
  const notices = [...change.notices];
  const removed = (dropped: CategoryOption) =>
    notices.push({ kind: "categoryRemoved", space: dropped.context });
  if (removedCategory) removed(removedCategory);
  if (category) {
    if (client && category.contextId !== client.contextId) removed(category);
    else {
      change = withCategory(change.draft, category);
      notices.push(...change.notices);
    }
  }
  return { draft: change.draft, notices };
}

/**
 * Paramètres d'espace, de client et de catégorie de `tasks.create`. Le client fixe lui-même l'espace (le
 * registre refuse un espace différent) : `context` seulement sans client.
 */
export function taskRefParams(
  draft: Draft,
  spaceNames: ReadonlyMap<string, string>,
): {
  side: Side;
  context?: string;
  client?: string;
  category?: string;
} {
  const space =
    draft.contextId === null ? undefined : spaceNames.get(draft.contextId);
  return {
    side: draft.side,
    ...(draft.client === null && space && { context: space }),
    ...(draft.client && { client: draft.client.name }),
    ...(draft.category && { category: draft.category.name }),
  };
}
