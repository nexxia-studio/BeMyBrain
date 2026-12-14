/** Centimes entiers → chaîne en euros « 579.00 », par arithmétique entière (jamais de flottant). */
export function centsToEuros(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new Error("centsToEuros : centimes entiers positifs attendus");
  }
  const rest = cents % 100;
  const euros = (cents - rest) / 100;
  return `${euros}.${String(rest).padStart(2, "0")}`;
}
