// Prix de la wishlist : le module stocke des centimes entiers (`price_cents`). Ici, formatage d'affichage et
// valeur de champ de saisie seulement ; aucun calcul monétaire en flottant (le montant est lu par chiffres).

function split(cents: number): { euros: number; rest: string } {
  return {
    euros: Math.trunc(cents / 100),
    rest: String(cents % 100).padStart(2, "0"),
  };
}

/** « 19,90 € » (fr), « €19.90 » (en) : Intl lit une chaîne décimale exacte, jamais un flottant calculé. */
export function formatPrice(priceCents: number, locale: string): string {
  const { euros, rest } = split(priceCents);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(`${euros}.${rest}` as `${number}`);
}

/** Saisie en euros d'un prix déjà enregistré (champ de modification) : virgule en français, point sinon. */
export function priceInputValue(
  priceCents: number | null,
  locale: string,
): string {
  if (priceCents === null) return "";
  const { euros, rest } = split(priceCents);
  return `${euros}${locale === "fr" ? "," : "."}${rest}`;
}
