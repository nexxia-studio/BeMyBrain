import { domainToUnicode } from "node:url";

/**
 * Titre de repli d'un souhait sans titre ni titre d'aperçu : nom du site du lien canonique (hostname, un seul
 * préfixe `www.` retiré, Unicode pour un domaine international). Chaîne vide si rien d'exploitable : l'appelant
 * garde alors son comportement d'avant (titre vide refusé). Le résultat passe ensuite la validation normale
 * du titre (TITLE_MAX).
 */
export function siteTitle(url: string): string {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return "";
  }
  const host = hostname.replace(/^www\./i, "");
  return domainToUnicode(host).trim();
}
