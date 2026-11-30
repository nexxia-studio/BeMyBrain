import { getUserTimeZone, todayIn } from "@/modules/core/time-zone";

// Une `due_on` est un jour calendaire sans fuseau (AAAA-MM-JJ). On ne la passe jamais par `new Date("AAAA-MM-JJ")`
// (minuit UTC : la veille à l'ouest de Greenwich) : on lit ses parties Y-M-D, on construit le minuit UTC de ce
// jour et on le formate en UTC, donc le même jour calendaire quel que soit le fuseau du navigateur.
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Jour localisé (« 12 mars 2028 » / « Mar 12, 2028 »), ou la chaîne telle quelle si elle n'a pas la forme attendue. */
export function formatDueDay(dueOn: string, locale: string): string {
  const match = ISO_DAY.exec(dueOn);
  if (!match) return dueOn;
  const [year, month, day] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** Un jour strictement avant aujourd'hui (jour calendaire de l'utilisateur) : l'ordre des chaînes ISO est celui des jours. */
export function isPastDay(
  dueOn: string,
  now: Date = new Date(),
  timeZone: string = getUserTimeZone(),
): boolean {
  return dueOn < todayIn(timeZone, now);
}
