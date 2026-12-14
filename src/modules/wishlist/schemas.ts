import { cleanText } from "@/modules/core/clean-text";

import { parseCategoryId, WishlistError } from "./errors";

// Entrées de la wishlist, validées à la main (pas de zod : même contrat que categories et bucket).
// Logique pure, sans base. Champs connus seulement : `workspaceId`, `kind`, `id`, `purchasedAt`, `imageUrl`,
// `priceCents`… sont refusés, jamais ignorés en silence. `imageUrl` n'a AUCUN champ ici : seul l'aperçu de
// lien (image.ts, fonction réservée au serveur) l'écrit, après sa propre vérification.

export const TITLE_MAX = 120;
export const BRAND_MAX = 60;
export const LINK_MAX = 2048;
/** 1 000 000 € en centimes (CHECK wishlist_items_price_cents_check). */
export const PRICE_MAX_CENTS = 100_000_000;
export const PRIORITIES = ["high", "medium", "someday"] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Intitulé : règle partagée (cleanText) ; plus de 120 caractères → title_too_long. */
export function cleanTitle(title: unknown): string {
  return cleanText(title, {
    max: TITLE_MAX,
    invalid: () => new WishlistError("invalid_params"),
    tooLong: () => new WishlistError("title_too_long"),
  });
}

/** Marque : règle partagée (cleanText) ; plus de 60 caractères → brand_too_long. Valeur stockée = valeur nettoyée. */
export function cleanBrand(brand: unknown): string {
  return cleanText(brand, {
    max: BRAND_MAX,
    invalid: () => new WishlistError("invalid_params"),
    tooLong: () => new WishlistError("brand_too_long"),
  });
}

/** Chaîne sans rien de visible (vide, espaces, U+00AD) : « pas de marque », ni refus ni valeur. */
const isBlank = (value: unknown) =>
  typeof value === "string" && value.replace(/[\s\u00AD]/gu, "") === "";

// Chiffres ASCII seulement, une virgule OU un point, une ou deux décimales, au plus 7 chiffres entiers.
const PRICE = /^([0-9]{1,7})(?:[.,]([0-9]{1,2}))?$/;

/**
 * Prix saisi en euros → centimes entiers, par lecture des chiffres (aucun flottant). Refus (invalid_price) :
 * tout ce qui n'est pas une chaîne `19`, `19,9` ou `19.90` (espaces, signes, exposant, séparateurs de milliers,
 * plus de deux décimales, chiffres non ASCII) et tout montant au-dessus de 1 000 000 €.
 */
export function parsePriceCents(value: unknown): number {
  if (typeof value !== "string") throw new WishlistError("invalid_price");
  const match = PRICE.exec(value);
  if (!match) throw new WishlistError("invalid_price");
  const euros = Number(match[1]); // au plus 7 chiffres : entier exact
  const decimals = Number((match[2] ?? "").padEnd(2, "0"));
  const cents = euros * 100 + decimals;
  if (cents > PRICE_MAX_CENTS) throw new WishlistError("invalid_price");
  return cents;
}

/**
 * Lien : https:// seulement, analysable par `new URL`, sans identifiants, sans espace, caractère de contrôle
 * ni caractère de format. Rend la forme canonique (`href`), celle qui est stockée ; ses 2048 caractères au
 * plus sont mesurés dessus (l'encodage peut l'allonger). Tout refus → invalid_url.
 */
export function parseLink(value: unknown): string {
  if (typeof value !== "string") throw new WishlistError("invalid_url");
  const raw = value.trim();
  if (/[\s\p{Cc}\p{Cf}]/u.test(raw)) throw new WishlistError("invalid_url");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new WishlistError("invalid_url");
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.hostname === "" ||
    url.href.length > LINK_MAX
  ) {
    throw new WishlistError("invalid_url");
  }
  return url.href;
}

export function parsePriority(value: unknown): Priority {
  if (!PRIORITIES.includes(value as Priority)) {
    throw new WishlistError("invalid_params");
  }
  return value as Priority;
}

/** Entrée publique d'ajout (avant validation) : le prix est saisi en euros, en texte. */
export type AddItemInput = {
  title: string;
  url?: string | null;
  /** Euros : « 19,90 », « 19.9 », « 19 ». */
  price?: string | null;
  priority?: Priority;
  categoryId?: string;
  /** Texte libre ; vide ou null : pas de marque. */
  brand?: string | null;
};

/** Entrée publique de modification : `url` ou `price` à null efface. */
export type UpdateItemInput = Partial<AddItemInput>;

type ParsedAdd = {
  title: string;
  url?: string;
  priceCents?: number;
  /** Absent : medium. */
  priority?: Priority;
  /** Absent : « Autre » de la wishlist. */
  categoryId?: string;
  /** Absent : pas de marque. */
  brand?: string;
};

type ParsedUpdate = {
  title?: string;
  /** null : efface le lien. */
  url?: string | null;
  /** null : efface le prix. */
  priceCents?: number | null;
  priority?: Priority;
  categoryId?: string;
  /** null : efface la marque. */
  brand?: string | null;
};

function asRecord(input: unknown, allowed: ReadonlySet<string>) {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new WishlistError("invalid_params");
  }
  const record = input as Record<string, unknown>;
  if (Object.keys(record).some((k) => !allowed.has(k))) {
    throw new WishlistError("invalid_params");
  }
  return record;
}

// Champs publics (le prix s'écrit `price`, en euros ; `priceCents` n'est pas une entrée).
const ADD_FIELDS = new Set([
  "title",
  "url",
  "price",
  "priority",
  "categoryId",
  "brand",
]);
const UPDATE_FIELDS = new Set([
  "title",
  "url",
  "price",
  "priority",
  "categoryId",
  "brand",
]);

export function parseAddInput(input: unknown): ParsedAdd {
  const record = asRecord(input, ADD_FIELDS);
  const out: ParsedAdd = { title: cleanTitle(record.title) };
  if (record.url !== undefined && record.url !== null) {
    out.url = parseLink(record.url);
  }
  if (record.price !== undefined && record.price !== null) {
    out.priceCents = parsePriceCents(record.price);
  }
  if (record.priority !== undefined) {
    out.priority = parsePriority(record.priority);
  }
  if (record.categoryId !== undefined) {
    out.categoryId = parseCategoryId(record.categoryId);
  }
  if (record.brand !== undefined && record.brand !== null) {
    if (!isBlank(record.brand)) out.brand = cleanBrand(record.brand);
  }
  return out;
}

export function parseUpdateInput(input: unknown): ParsedUpdate {
  const record = asRecord(input, UPDATE_FIELDS);
  const out: ParsedUpdate = {};
  if (record.title !== undefined) out.title = cleanTitle(record.title);
  if (record.url !== undefined) {
    out.url = record.url === null ? null : parseLink(record.url);
  }
  if (record.price !== undefined) {
    out.priceCents =
      record.price === null ? null : parsePriceCents(record.price);
  }
  if (record.priority !== undefined) {
    out.priority = parsePriority(record.priority);
  }
  if (record.categoryId !== undefined) {
    out.categoryId = parseCategoryId(record.categoryId);
  }
  if (record.brand !== undefined) {
    out.brand =
      record.brand === null || isBlank(record.brand)
        ? null
        : cleanBrand(record.brand);
  }
  if (Object.keys(out).length === 0) throw new WishlistError("invalid_params");
  return out;
}
