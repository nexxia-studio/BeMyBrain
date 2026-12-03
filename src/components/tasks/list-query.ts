// Requête de `/tasks` gardée par les liens qui quittent la page puis y reviennent (ligne ou carte → détail,
// détail → liste ou tableau, sous-tâche, parente, corbeille) : l'interrupteur « Terminées » de la liste, et
// « Tout voir » des colonnes Terminée et Annulée du tableau, et les filtres client et catégorie (spec todo-pro,
// Q6 : dans l'adresse seulement ; jamais les cookies de côté et d'espace, deux mécanismes séparés).

/** Paramètre d'adresse de l'interrupteur « Terminées ». */
export const COMPLETED_PARAM = "completed";
/** Paramètres d'adresse de « Tout voir » : colonne Terminée, colonne Annulée du tableau. */
export const DONE_PARAM = "done";
export const CANCELED_PARAM = "canceled";
/** Valeur de « Tout voir ». */
export const SEE_ALL = "all";
/** Paramètres d'adresse des filtres Client et Catégorie. */
export const CLIENT_PARAM = "client";
export const CATEGORY_PARAM = "category";
/** Valeur « Sans client » / « Sans catégorie » : le littéral `"none"` du registre d'actions. */
export const NONE_FILTER = "none";

// Pas de zod ici (importé par des composants client, gotcha CSP `eval`).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Search = Record<string, string | string[] | undefined>;

// Paramètres gardés et leur seule valeur admise, dans l'ordre d'écriture.
const KEPT = [
  [COMPLETED_PARAM, "1"],
  [DONE_PARAM, SEE_ALL],
  [CANCELED_PARAM, SEE_ALL],
] as const;

/** Valeur d'un filtre de l'adresse : un uuid (en minuscules) ou `"none"` ; sinon `undefined` (ignoré). */
export function readRefParam(search: Search, name: string): string | undefined {
  const value = search[name];
  if (typeof value !== "string") return undefined;
  if (value === NONE_FILTER) return value;
  return UUID.test(value) ? value.toLowerCase() : undefined;
}

/** Requête gardée (`?completed=1`, `?done=all&canceled=all`, `?client=<id>`…), chaîne vide sans rien à garder. */
export function listQuery(search: Search): string {
  const parts: string[] = KEPT.filter(
    ([name, value]) => search[name] === value,
  ).map(([name, value]) => `${name}=${value}`);
  for (const name of [CLIENT_PARAM, CATEGORY_PARAM]) {
    const value = readRefParam(search, name);
    if (value !== undefined) parts.push(`${name}=${value}`);
  }
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

/** Client ou catégorie proposé au filtre : seuls l'identifiant et l'espace comptent ici. */
type RefInSpace = { id: string; contextId: string };

/** Filtres effectifs : un id (actif, de l'espace filtré), `"none"`, ou `null` (aucun filtre). */
export type RefFilters = { client: string | null; category: string | null };

/**
 * Filtres de l'adresse retenus. `clients` et `categories` sont les actifs du workspace : un identifiant
 * introuvable, archivé (donc absent), ou d'un autre espace que `contextId` (filtre d'espace) est ignoré, sans
 * erreur. Ne lit ni n'écrit aucun cookie.
 */
export function readFilters(
  search: Search,
  options: {
    clients: RefInSpace[];
    categories: RefInSpace[];
    contextId: string | null;
  },
): RefFilters {
  const pick = (name: string, known: RefInSpace[]): string | null => {
    const value = readRefParam(search, name);
    if (value === undefined) return null;
    if (value === NONE_FILTER) return value;
    const found = known.find((item) => item.id === value);
    return found &&
      (options.contextId === null || found.contextId === options.contextId)
      ? value
      : null;
  };
  return {
    client: pick(CLIENT_PARAM, options.clients),
    category: pick(CATEGORY_PARAM, options.categories),
  };
}

/** Requête gardée, un paramètre posé (`value`) ou retiré (`null`). */
export function listQueryWith(
  search: Search,
  name: string,
  value: string | null,
): string {
  return listQuery({ ...search, [name]: value ?? undefined });
}
