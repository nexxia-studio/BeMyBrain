import { classifyHost, isAllowedAddress } from "./ip-guard";
import { parseLink } from "./schemas";

/**
 * Règle UNIQUE d'URL d'image d'aperçu (SSRF côté navigateur : l'image est chargée par le client) : https,
 * 2048 au plus, sans identifiants (parseLink), port 443 seul, puis hôte revérifié : IP littérale non publique, `localhost`,
 * suffixes de réseaux privés et formes trompeuses refusés (classifyHost, isAllowedAddress). Rend la forme
 * canonique, ou null. Utilisée par setItemImage (avant toute requête) et par l'aperçu (cleanImage).
 */
export function checkImageUrl(raw: unknown): string | null {
  try {
    const href = parseLink(raw);
    const url = new URL(href);
    // Port : seulement 443 (`URL.port` est vide pour le port par défaut, déjà canonicalisé). Le lien du souhait
    // (parseLink seul) garde son port : il est cliqué par l'utilisateur, pas chargé automatiquement.
    if (url.port !== "") return null;
    const host = classifyHost(url.hostname);
    if (host.kind === "refused") return null;
    if (host.kind === "ip" && !isAllowedAddress(host.ip)) return null;
    return href;
  } catch {
    return null;
  }
}
