// Syntaxe de saisie `@client` et `#catégorie` (spec todo-pro, « Syntaxe de saisie »), partagée par l'ajout
// rapide et la palette. Pure, sans zod ni React : importable par un composant client. Elle découpe le texte ;
// les noms viennent des listes lues par l'appelant, SANS les archivés.
import { matchName, rankMatches } from "@/modules/core/name-key";

export const MENU_MAX_ROWS = 8;

export type TokenSign = "@" | "#";

export type QuickToken = {
  sign: TokenSign;
  /** Texte sans le signe. */
  query: string;
  /** Texte avec le signe. */
  raw: string;
  start: number;
  /** Position qui suit le dernier caractère. */
  end: number;
  /** Une espace suit : le jeton est terminé. */
  closed: boolean;
  state: "armed" | "disarmed";
};

/** Jeton désarmé (Échap) : reste du texte tant qu'il n'est pas modifié. */
export type DisarmedToken = { start: number; raw: string };

export type ParsedQuickInput = {
  text: string;
  tokens: QuickToken[];
  /** Le texte sans les jetons armés. */
  title: string;
  /** Jeton armé sous le curseur : c'est lui qui ouvre le menu. */
  active: QuickToken | null;
  /** Jeton armé que l'espace tapée à l'instant vient de fermer (curseur juste après elle). */
  justClosed: QuickToken | null;
};

export type QuickCandidate = {
  id: string;
  name: string;
  contextId: string;
  /** Client parent d'une marque. */
  parentId?: string | null;
};

export type QuickContext = {
  /** Espace Pro de la tâche s'il est fixé, sinon `null` (un espace Privé vaut `null`). */
  contextId: string | null;
  /** Clients récents, du plus récent au plus ancien. */
  recentIds?: readonly string[];
};

export type TokenResolution<T> =
  /** Correspondance exacte unique, préfixe d'aucun autre nom : se résout sans le menu. */
  | { kind: "resolved"; match: T; matches: T[] }
  /** `exact` : un nom correspond exactement, le menu reste ouvert après l'espace. */
  | { kind: "menu"; matches: T[]; exact: boolean }
  | { kind: "unresolved"; matches: T[] };

export type QuickResolution<C, K> = {
  client: C | null;
  category: K | null;
  /** Catégorie écartée parce que le client appartient à un autre espace : à annoncer. */
  removedCategory: K | null;
  /** Le texte sans les jetons résolus. */
  title: string;
  /** Jetons armés sans résolution : l'envoi est bloqué tant qu'il en reste. */
  unresolved: QuickToken[];
};

// Début du texte ou après une espace, jusqu'à l'espace suivante.
const TOKEN = /(?<!\S)[@#]\S+/g;
// « #2 », « #123 », « #123, » : numéros de ticket, toujours du texte.
const TICKET = /^#\d+\p{P}*$/u;

function cut(text: string, token: Pick<QuickToken, "start" | "end">): string {
  return text.slice(0, token.start) + text.slice(token.end).replace(/^\s+/, "");
}

function without(text: string, tokens: readonly QuickToken[]): string {
  // De la fin vers le début : les positions qui précèdent restent justes.
  return [...tokens].reverse().reduce(cut, text).trim();
}

export function parseQuickInput(
  text: string,
  caret: number = text.length,
  disarmed: readonly DisarmedToken[] = [],
): ParsedQuickInput {
  const tokens: QuickToken[] = [];
  for (const found of text.matchAll(TOKEN)) {
    const raw = found[0];
    if (TICKET.test(raw)) continue;
    const start = found.index;
    const end = start + raw.length;
    const off = disarmed.some((d) => d.start === start && d.raw === raw);
    tokens.push({
      sign: raw[0] as TokenSign,
      query: raw.slice(1),
      raw,
      start,
      end,
      closed: end < text.length,
      state: off ? "disarmed" : "armed",
    });
  }
  const armed = tokens.filter((t) => t.state === "armed");
  return {
    text,
    tokens,
    title: without(text, armed),
    active: armed.find((t) => caret > t.start && caret <= t.end) ?? null,
    justClosed: armed.find((t) => t.closed && caret === t.end + 1) ?? null,
  };
}

export function disarm(token: QuickToken): DisarmedToken {
  return { start: token.start, raw: token.raw };
}

/**
 * Reporte les jetons désarmés après une modification du texte : un jeton non touché suit sa nouvelle
 * position, un jeton modifié ou effacé est oublié. `caret` (dans `next`) situe la modification quand le
 * texte seul est ambigu (le même mot tapé devant).
 */
export function carryDisarmed(
  previous: string,
  next: string,
  disarmed: readonly DisarmedToken[],
  caret: number = next.length,
): DisarmedToken[] {
  const shortest = Math.min(previous.length, next.length);
  let suffix = 0;
  while (
    suffix < Math.min(shortest, next.length - caret) &&
    previous.at(-1 - suffix) === next.at(-1 - suffix)
  )
    suffix++;
  let prefix = 0;
  while (prefix < shortest - suffix && previous[prefix] === next[prefix])
    prefix++;

  const moved = disarmed.flatMap((mark) => {
    if (mark.start + mark.raw.length <= prefix) return [mark];
    if (mark.start < previous.length - suffix) return [];
    return [{ ...mark, start: mark.start + next.length - previous.length }];
  });
  const { tokens } = parseQuickInput(next);
  return moved.filter((mark) =>
    tokens.some((t) => t.start === mark.start && t.raw === mark.raw),
  );
}

/** Retire un jeton devenu puce ; le curseur revient à sa place. */
export function removeToken(
  text: string,
  token: QuickToken,
): { text: string; caret: number } {
  return { text: cut(text, token), caret: token.start };
}

/** Exacte, récents, alphabétique ; les marques suivent leur parent quand il est proposé. */
function menuRows<T extends QuickCandidate>(
  query: string,
  candidates: readonly T[],
  recentIds: readonly string[],
): T[] {
  const ranked = rankMatches(query, candidates, recentIds);
  // Toutes les marques, classées de la même façon (récents puis alphabétique), que leur nom corresponde ou non.
  const recency = (item: T) => {
    const index = recentIds.indexOf(item.id);
    return index === -1 ? recentIds.length : index;
  };
  const brands = candidates
    .filter((c) => c.parentId)
    .sort(
      (a, b) => recency(a) - recency(b) || a.name.localeCompare(b.name, "fr"),
    );
  const rows = new Set<T>();
  for (const item of ranked) {
    rows.add(item);
    for (const brand of brands) if (brand.parentId === item.id) rows.add(brand);
  }
  return [...rows].slice(0, MENU_MAX_ROWS);
}

export function resolveToken<T extends QuickCandidate>(
  token: QuickToken,
  candidates: readonly T[],
  context: QuickContext,
): TokenResolution<T> {
  const scoped =
    token.sign === "#" && context.contextId !== null
      ? candidates.filter((c) => c.contextId === context.contextId)
      : candidates;
  const matches = menuRows(token.query, scoped, context.recentIds ?? []);
  if (matches.length === 0) return { kind: "unresolved", matches };
  const found = scoped.filter((c) => matchName(token.query, c.name) !== null);
  const exact = found.filter((c) => matchName(token.query, c.name) === "exact");
  if (found.length === 1 && exact.length === 1)
    return { kind: "resolved", match: exact[0]!, matches };
  return { kind: "menu", matches, exact: exact.length > 0 };
}

/**
 * Résout tout le texte d'un coup (palette, envoi), dans l'ordre de la saisie : un second `@` ou `#`
 * remplace le premier. Le client fixe l'espace des catégories ; sans espace fixé, la catégorie résolue le
 * fixe aussi. Seules les correspondances exactes uniques se résolvent ; le reste est rendu dans `unresolved`.
 */
export function resolveQuickInput<
  C extends QuickCandidate,
  K extends QuickCandidate,
>(
  parsed: ParsedQuickInput,
  sources: { clients: readonly C[]; categories: readonly K[] },
  context: QuickContext,
): QuickResolution<C, K> {
  // Espace du client, sinon celui déjà posé ; à défaut, celui de la catégorie résolue.
  let contextId = context.contextId;
  let client: C | null = null;
  let category: K | null = null;
  let removedCategory: K | null = null;
  const resolved: QuickToken[] = [];
  const waiting: QuickToken[] = [];
  // Position du dernier `#` qui a posé une catégorie : un `#` écrit avant lui est déjà remplacé.
  let categoryStart = -1;

  function takeCategory(token: QuickToken): boolean {
    const result = resolveToken(token, sources.categories, {
      contextId: contextId ?? (category as K | null)?.contextId ?? null,
    });
    if (result.kind !== "resolved") return false;
    resolved.push(token);
    if (token.start > categoryStart) {
      categoryStart = token.start;
      category = result.match;
      removedCategory = null;
    }
    return true;
  }

  for (const token of parsed.tokens) {
    if (token.state === "disarmed") continue;
    if (token.sign === "#") {
      if (!takeCategory(token)) waiting.push(token);
      continue;
    }
    const result = resolveToken(token, sources.clients, context);
    if (result.kind !== "resolved") {
      waiting.push(token);
      continue;
    }
    client = result.match;
    contextId = client.contextId;
    resolved.push(token);
    // Assertion : TypeScript ne suit pas l'affectation faite dans `takeCategory`.
    const current = category as K | null;
    if (current && current.contextId !== contextId) {
      removedCategory = current;
      category = null;
    }
  }
  // « #seo @gemology » : ambigu à sa place, résolu une fois l'espace connu.
  const unresolved = waiting.filter(
    (token) => token.sign === "@" || !takeCategory(token),
  );

  return {
    client,
    category,
    removedCategory,
    title: without(
      parsed.text,
      resolved.sort((a, b) => a.start - b.start),
    ),
    unresolved,
  };
}
