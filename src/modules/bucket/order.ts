// Tri de la bucket list (logique pure, sans base) : non faits par date croissante, sans date en dernier ;
// faits à part, le plus récemment fait d'abord. Égalités départagées par création puis id : ordre stable.

export type BucketItem = {
  id: string;
  title: string;
  categoryId: string;
  /** Jour AAAA-MM-JJ, sans fuseau. */
  dueOn: string | null;
  doneAt: Date | null;
  createdAt: Date;
};

// Les uuid sont comparés en minuscules (même piège que relationLine du module tasks).
const byId = (a: BucketItem, b: BucketItem) => {
  const x = a.id.toLowerCase();
  const y = b.id.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};
const byCreation = (a: BucketItem, b: BucketItem) =>
  a.createdAt.getTime() - b.createdAt.getTime() || byId(a, b);

function byDue(a: BucketItem, b: BucketItem): number {
  if (a.dueOn === b.dueOn) return byCreation(a, b);
  if (a.dueOn === null) return 1;
  if (b.dueOn === null) return -1;
  return a.dueOn < b.dueOn ? -1 : 1; // ISO : l'ordre des chaînes est l'ordre des jours
}

export function splitAndSort(items: readonly BucketItem[]): {
  open: BucketItem[];
  done: BucketItem[];
} {
  const open = items.filter((i) => i.doneAt === null).sort(byDue);
  const done = items
    .filter((i) => i.doneAt !== null)
    .sort(
      (a, b) => b.doneAt!.getTime() - a.doneAt!.getTime() || byCreation(a, b),
    );
  return { open, done };
}
