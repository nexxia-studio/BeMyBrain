import { domainToUnicode } from "node:url";

import { TITLE_MAX } from "./schemas";

/**
 * Titre de repli d'un souhait sans titre ni titre d'aperçu : nom du site du lien canonique (hostname, un seul
 * préfixe `www.` retiré, Unicode pour un domaine international). Chaîne vide si rien d'exploitable : l'appelant
 * garde alors son comportement d'avant (titre vide refusé). Point final du nom retiré ; tronqué à TITLE_MAX
 * caractères (un nom de 253 caractères ne doit pas faire refuser un titre qu'Antoine n'a pas saisi). Le
 * résultat passe ensuite la validation normale du titre.
 */
export function siteTitle(url: string): string {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return "";
  }
  const host = hostname.replace(/^www\./i, "").replace(/\.$/, "");
  return Array.from(domainToUnicode(host).trim()).slice(0, TITLE_MAX).join("");
}
