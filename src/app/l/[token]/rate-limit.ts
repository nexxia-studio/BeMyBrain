// Frein des cochages invités : guest.set_checked n'a aucune limite en SQL (cocher un article déjà coché fait
// avancer `rev`, donc des relectures via Ably). Fenêtre fixe par hachage de jeton, en mémoire de l'instance.
// raccourci: compteur par instance serverless (chaque instance a le sien, une instance froide repart de zéro) —
// le remplacer par un compteur en base ou la règle de pare-feu Vercel sur les POST de /l/* si l'abus se voit.

export const CHECK_LIMIT = 60;
export const CHECK_WINDOW_MS = 60_000;
// Plafond mémoire : au-delà, les fenêtres échues sont purgées, puis les plus anciennes évincées.
// Évincer une clé la remet à zéro : sous un flot de clés distinctes, le frein s'assouplit plutôt que la mémoire ne grossit.
// Limite serverless : la table est propre à l'instance, perdue à son recyclage.
export const MAX_TRACKED = 1000;

const windows = new Map<string, { startedAt: number; count: number }>();

// Un seul parcours par fenêtre de temps (pas à chaque appel) : purge des échues, puis éviction des plus anciennes.
let lastSweep = Number.NEGATIVE_INFINITY;
function shrink(now: number): void {
  if (now - lastSweep >= CHECK_WINDOW_MS) {
    lastSweep = now;
    for (const [k, w] of windows)
      if (now - w.startedAt >= CHECK_WINDOW_MS) windows.delete(k);
  }
  // Hors parcours : éviction en O(1) par clé, de la plus ancienne (tête de la Map) à la plus récente.
  for (const k of windows.keys()) {
    if (windows.size < MAX_TRACKED) break;
    windows.delete(k);
  }
}

/** Vrai si ce cochage est admis, faux au-delà de CHECK_LIMIT par fenêtre pour ce lien. */
export function allowCheck(key: string, now: number = Date.now()): boolean {
  const current = windows.get(key);
  if (!current || now - current.startedAt >= CHECK_WINDOW_MS) {
    // Une fenêtre qui se renouvelle passe en queue de la Map : l'ordre d'insertion est l'ordre d'âge.
    windows.delete(key);
    if (windows.size >= MAX_TRACKED) shrink(now);
    windows.set(key, { startedAt: now, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= CHECK_LIMIT;
}

/**
 * Frein de l'émission de jetons d'abonnement (tâche 30), même mécanisme et même fenêtre que le cochage, sous un
 * préfixe de clé à part : un client légitime en demande un tous les ~9 minutes, la limite n'arrête que l'abus.
 */
export function allowRealtimeToken(
  key: string,
  now: number = Date.now(),
): boolean {
  return allowCheck(`rt:${key}`, now);
}

/** Pour les tests. */
export function resetCheckLimit(): void {
  windows.clear();
  lastSweep = Number.NEGATIVE_INFINITY;
}

/** Pour les tests : nombre de fenêtres suivies. */
export function trackedCount(): number {
  return windows.size;
}
