import { cleanText } from "@/modules/core/clean-text";

import { BRAND_MAX, PRICE_MAX_CENTS } from "./schemas";

// Lecture du prix, de la marque et de la catégorie d'une page (BRAIN-106, [security] : entrée hostile).
// Fonctions pures, sans réseau. Aucun flottant pour l'argent : les centimes viennent de la lecture des chiffres.

/** Valeur voulue d'un nœud Product (null si absente). */
export type ProductPick<T> = (product: Record<string, unknown>) => T | null;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const PRICE = /^([0-9]{1,7})(?:[.,]([0-9]{1,2}))?$/;

/**
 * Prix de page → centimes entiers. Nombre JSON fini ou chaîne `19`, `19,9`, `19.90` ; tout le reste
 * (exposant, signe, milliers, 3 décimales, objet) → null, comme 0 (prix non renseigné) et > 1 000 000 €.
 */
export function parsePreviewPrice(value: unknown): number | null {
  let text: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    text = String(value); // « 1e-7 » ou « 1e+21 » : refusés par le motif ci-dessous
  } else if (typeof value === "string") {
    text = value.trim();
  } else {
    return null;
  }
  const match = PRICE.exec(text);
  if (!match) return null;
  const cents =
    Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents === 0 || cents > PRICE_MAX_CENTS ? null : cents;
}

const MAX_OFFERS = 10;

const isEuro = (currency: unknown) =>
  typeof currency === "string" && currency.trim().toUpperCase() === "EUR";

/** Prix en euro de `Product.offers` : objet, tableau (10 offres au plus) ou AggregateOffer (price, puis lowPrice). */
export const pickOffersPrice: ProductPick<number> = (product) => {
  const offers = Array.isArray(product.offers)
    ? product.offers.slice(0, MAX_OFFERS)
    : [product.offers];
  for (const offer of offers) {
    if (!isRecord(offer)) continue;
    // Devise de l'offre, à défaut celle du Product.
    const currency = offer.priceCurrency ?? product.priceCurrency;
    if (!isEuro(currency)) continue;
    const cents =
      parsePreviewPrice(offer.price) ?? parsePreviewPrice(offer.lowPrice);
    if (cents !== null) return cents;
  }
  return null;
};

const nonBlank = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v : null;

/** `Product.brand` : chaîne, objet `{ name }` ou tableau (premier). */
export const pickBrand: ProductPick<string> = (product) => {
  const one = (v: unknown): string | null =>
    typeof v === "string" ? nonBlank(v) : isRecord(v) ? nonBlank(v.name) : null;
  const { brand } = product;
  return Array.isArray(brand) ? one(brand[0]) : one(brand);
};

const CATEGORY_RAW_MAX = 200;

// Une chaîne de plus de 200 caractères est IGNORÉE (pas coupée) : ce n'est pas une catégorie, et la couper
// donnerait un mot d'indice arbitraire.
/** `Product.category` : chaîne (≤ 200 caractères) ou premier d'un tableau. */
export const pickCategory: ProductPick<string> = (product) => {
  const { category } = product;
  const value = nonBlank(Array.isArray(category) ? category[0] : category);
  return value !== null && value.length <= CATEGORY_RAW_MAX ? value : null;
};

const MARKETPLACE_BRANDS = new Set(["amazon", "fnac", "zalando", "coolblue"]);
// Suffixe public court : `fr`, `com.be`, `co.uk`.
const SHORT_SUFFIX = /^[a-z]{2,3}$/;

/**
 * Place de marché d'après l'hôte de la page FINALE : un label `amazon`, `fnac`, `zalando` ou `coolblue` suivi
 * d'un ou deux labels courts (`www.amazon.com.be`), ou `bol.com` (sous-domaines compris). Comparaison par labels :
 * `notamazon.fr` et `amazon.example.com` ne sont pas reconnus.
 */
export function isMarketplaceHost(hostname: string): boolean {
  const labels = hostname.toLowerCase().replace(/\.$/, "").split(".");
  const n = labels.length;
  if (n >= 2 && labels[n - 2] === "bol" && labels[n - 1] === "com") return true;
  return labels.some((label, i) => {
    if (!MARKETPLACE_BRANDS.has(label)) return false;
    const rest = labels.slice(i + 1);
    return (
      rest.length >= 1 &&
      rest.length <= 2 &&
      rest.every((l) => SHORT_SUFFIX.test(l))
    );
  });
}

// Comme la catégorie : 200 caractères lus au plus avant nettoyage (entrée hostile), puis coupe à 60.
const BRAND_RAW_MAX = 200;

/** Marque nettoyée (cleanText), coupée à 60 points de code sans casser un graphème ; vide ou refusée → null. */
export function previewBrand(raw: string | null): string | null {
  if (raw === null) return null;
  try {
    const clean = cleanText(raw.slice(0, BRAND_RAW_MAX), {
      max: BRAND_RAW_MAX,
      invalid: () => new Error("invalid"),
      tooLong: () => new Error("too_long"),
    });
    let out = "";
    let count = 0;
    for (const { segment } of new Intl.Segmenter("fr", {
      granularity: "grapheme",
    }).segment(clean)) {
      const size = [...segment].length;
      if (count + size > BRAND_MAX) break;
      out += segment;
      count += size;
    }
    out = out.trim();
    return out === "" ? null : out;
  } catch {
    return null;
  }
}
