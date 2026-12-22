// Comparaison de noms (clients, catégories), sans zod ni React : importable par un composant client.
// Même règle que la colonne SQL `clients.name_key` :
// lower(regexp_replace(normalize(name, NFD), '[\u0300-\u036f]', '', 'g')).
// L'ordre compte : NFD, retrait des marques, puis minuscules (İstanbul → istanbul).
export function nameKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

// nameKey sans espaces ni ponctuation.
export function compactKey(value: string): string {
  return nameKey(value).replace(/[\s\p{P}]/gu, "");
}

export type NameMatch = "exact" | "prefix";

// exact : même clé ou même forme compacte ; prefix : préfixe du nom entier, d'un de ses mots ou de sa forme compacte.
export function matchName(query: string, name: string): NameMatch | null {
  const q = nameKey(query).trim();
  if (q === "") return null;
  const key = nameKey(name).trim();
  if (q === key) return "exact";
  const compactQuery = compactKey(query);
  if (compactQuery !== "" && compactQuery === compactKey(name)) return "exact";
  if (key.startsWith(q)) return "prefix";
  if (
    key.split(/[\s\p{P}]+/u).some((word) => word !== "" && word.startsWith(q))
  )
    return "prefix";
  if (compactQuery !== "" && compactKey(name).startsWith(compactQuery))
    return "prefix";
  return null;
}

// Exacte d'abord, puis récents (dans l'ordre de `recentIds`), puis ordre alphabétique en français.
export function rankMatches<T extends { id: string; name: string }>(
  query: string,
  items: readonly T[],
  recentIds: readonly string[],
): T[] {
  const ranked: { item: T; exact: boolean; recent: number }[] = [];
  for (const item of items) {
    const match = matchName(query, item.name);
    if (match === null) continue;
    const recent = recentIds.indexOf(item.id);
    ranked.push({
      item,
      exact: match === "exact",
      recent: recent === -1 ? Infinity : recent,
    });
  }
  ranked.sort(
    (a, b) =>
      Number(b.exact) - Number(a.exact) ||
      (a.recent === b.recent ? 0 : a.recent < b.recent ? -1 : 1) ||
      a.item.name.localeCompare(b.item.name, "fr"),
  );
  return ranked.map((r) => r.item);
}

// Clé de recherche d'un nom saisi : mêmes NFC, espaces repliés et U+00AD retiré que le nom stocké, puis nameKey.
export function lookupKey(name: string): string {
  return nameKey(
    name
      .normalize("NFC")
      .replace(/\u00AD/gu, "")
      .replace(/\s+/gu, " ")
      .trim(),
  );
}

// Résolution d'un nom par une action (assistant, filtres) : égalité à la casse, aux accents et à la forme
// compacte près, JAMAIS un préfixe. Une clé exacte (espaces repliés) l'emporte ; sans elle, toutes les
// formes compactes égales (« a-b » trouve « A B » et « AB » : l'appelant décide de l'ambiguïté).
export function matchExactName<T extends { name: string }>(
  query: string,
  items: readonly T[],
): T[] {
  const key = lookupKey(query);
  if (key === "") return [];
  const exact = items.filter((item) => lookupKey(item.name) === key);
  if (exact.length > 0) return exact;
  const compact = compactKey(query);
  if (compact === "") return [];
  return items.filter((item) => compactKey(item.name) === compact);
}
