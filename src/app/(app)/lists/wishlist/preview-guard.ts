import { classifyHost, isAllowedAddress } from "@/modules/wishlist/ip-guard";
import { parseLink } from "@/modules/wishlist/schemas";

// Helpers des actions de la wishlist, hors "use server" (un fichier d'actions n'exporte que des fonctions
// async). Frein des aperçus de lien et revérification de l'URL d'image.

// Aperçus par utilisateur et par fenêtre : un aperçu est un appel réseau sortant (4 s, 512 Kio) déclenché par
// une entrée utilisateur ; ce frein borne l'usage de la machine comme relais, pas l'usage normal (coller un lien).
export const PREVIEW_LIMIT = 10;
export const PREVIEW_WINDOW_MS = 60_000;
// Plafond mémoire : au-delà, les fenêtres échues sont purgées, puis les plus anciennes évincées (évincer une
// clé la remet à zéro : sous un flot d'utilisateurs, le frein s'assouplit plutôt que la mémoire ne grossit).
export const PREVIEW_MAX_TRACKED = 1000;

// raccourci: compteur par instance serverless (chaque instance a le sien, une instance froide repart de zéro,
// donc la limite réelle est un multiple de PREVIEW_LIMIT) — le passer en base ou en règle de pare-feu Vercel
// (BRAIN-26) si l'abus se voit.
const windows = new Map<string, { startedAt: number; count: number }>();
let lastSweep = Number.NEGATIVE_INFINITY;

function shrink(now: number): void {
  if (now - lastSweep >= PREVIEW_WINDOW_MS) {
    lastSweep = now;
    for (const [k, w] of windows)
      if (now - w.startedAt >= PREVIEW_WINDOW_MS) windows.delete(k);
  }
  for (const k of windows.keys()) {
    if (windows.size < PREVIEW_MAX_TRACKED) break;
    windows.delete(k);
  }
}

/** Vrai si cet aperçu est admis pour cet utilisateur, faux au-delà de PREVIEW_LIMIT par fenêtre. */
export function allowPreview(
  userId: string,
  now: number = Date.now(),
): boolean {
  const current = windows.get(userId);
  if (!current || now - current.startedAt >= PREVIEW_WINDOW_MS) {
    windows.delete(userId);
    if (windows.size >= PREVIEW_MAX_TRACKED) shrink(now);
    windows.set(userId, { startedAt: now, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= PREVIEW_LIMIT;
}

/** Pour les tests. */
export function resetPreviewLimit(): void {
  windows.clear();
  lastSweep = Number.NEGATIVE_INFINITY;
}

/** Pour les tests : nombre de fenêtres suivies. */
export function trackedPreviewCount(): number {
  return windows.size;
}

/**
 * URL d'image revérifiée avant stockage (défense en profondeur : `fetchLinkPreview` l'a déjà fait) : https,
 * 2048 au plus, sans identifiants (parseLink), hôte ni localhost, ni forme trompeuse, ni adresse non publique.
 * Rend la forme canonique, ou null.
 */
export function safeImageUrl(raw: unknown): string | null {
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
