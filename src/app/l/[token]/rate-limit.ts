// Frein des cochages invités : guest.set_checked n'a aucune limite en SQL (cocher un article déjà coché fait
// avancer `rev`, donc des relectures via Ably). Fenêtre fixe par hachage de jeton, en mémoire de l'instance.
// raccourci: compteur par instance serverless (chaque instance a le sien, une instance froide repart de zéro) —
// le remplacer par un compteur en base ou la règle de pare-feu Vercel sur les POST de /l/* si l'abus se voit.

export const CHECK_LIMIT = 60;
export const CHECK_WINDOW_MS = 60_000;
// Au-delà, les fenêtres échues sont purgées : la table ne grossit pas sans borne.
const MAX_TRACKED = 1000;

const windows = new Map<string, { startedAt: number; count: number }>();

/** Vrai si ce cochage est admis, faux au-delà de CHECK_LIMIT par fenêtre pour ce lien. */
export function allowCheck(key: string, now: number = Date.now()): boolean {
  if (windows.size >= MAX_TRACKED) {
    for (const [k, w] of windows)
      if (now - w.startedAt >= CHECK_WINDOW_MS) windows.delete(k);
  }
  const current = windows.get(key);
  if (!current || now - current.startedAt >= CHECK_WINDOW_MS) {
    windows.set(key, { startedAt: now, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= CHECK_LIMIT;
}

/** Pour les tests. */
export function resetCheckLimit(): void {
  windows.clear();
}
