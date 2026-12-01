// Nom de la liste de courses. « Courses » est écrit en base à la création (contenu, pas interface) : il est
// affiché traduit seulement quand il vaut exactement cette valeur par défaut ; un nom saisi n'est jamais traduit
// et rien n'est écrit en base (BRAIN-104). Module sans dépendance : importable côté client comme serveur.
export const DEFAULT_LIST_NAME = "Courses";

export function displayListName(name: string, translatedDefault: string) {
  return name === DEFAULT_LIST_NAME ? translatedDefault : name;
}
