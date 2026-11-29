import { classifyHost, isAllowedAddress } from "./ip-guard";
import { parseLink } from "./schemas";

/**
 * Règle UNIQUE d'URL d'image d'aperçu (SSRF côté navigateur : l'image est chargée par le client) : https,
 * 2048 au plus, sans identifiants (parseLink), puis hôte revérifié : IP littérale non publique, `localhost`,
 * suffixes de réseaux privés et formes trompeuses refusés (classifyHost, isAllowedAddress). Rend la forme
 * canonique, ou null. Utilisée par setItemImage (avant toute requête) et par l'aperçu (cleanImage).
 */
export function checkImageUrl(raw: unknown): string | null {
  try {
    const href = parseLink(raw);
    const host = classifyHost(new URL(href).hostname);
    if (host.kind === "refused") return null;
    if (host.kind === "ip" && !isAllowedAddress(host.ip)) return null;
    return href;
  } catch {
    return null;
  }
}
