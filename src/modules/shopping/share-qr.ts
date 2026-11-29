import "server-only";

import { renderSVG } from "uqr";

import { ShoppingError } from "./errors";

/** Un lien de partage fait ~80 caractères ; au-delà, ce n'est pas un lien de partage. */
const MAX_URL_LENGTH = 1000;
/** Zone calme de la norme (4 modules) : sans elle, certains lecteurs ratent le code. */
const QUIET_ZONE = 4;

/**
 * QR code du lien de partage, généré ici, sans requête réseau : un SVG rendu en URL `data:` pour une balise
 * `<img>`. `img-src` de la CSP admet déjà `data:` (src/lib/security-headers.ts) : rien à élargir, et une
 * image ne peut ni exécuter de script ni lire la page. Le SVG ne contient que des nombres (rectangle et
 * chemin) : l'URL n'y figure pas en clair, et le contenu est encodé en pourcentage.
 * Correction d'erreur M (15 %). Une URL vide, trop longue ou hors capacité lève `ShoppingError` `invalid_params`.
 */
export function renderShareQr(url: string): string {
  if (typeof url !== "string" || url === "" || url.length > MAX_URL_LENGTH) {
    throw new ShoppingError("invalid_params");
  }
  let svg: string;
  try {
    svg = renderSVG(url, { ecc: "M", border: QUIET_ZONE });
  } catch {
    // Hors capacité du QR (UTF-8 long) : message neutre, la cause brute ne remonte pas.
    throw new ShoppingError("invalid_params");
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
