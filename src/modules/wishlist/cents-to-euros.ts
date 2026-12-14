/** Centimes entiers → chaîne en euros « 579.00 », par arithmétique entière (jamais de flottant). */
export function centsToEuros(cents: number): string {
  const euros = Math.trunc(cents / 100);
  const rest = cents % 100;
  return `${euros}.${String(rest).padStart(2, "0")}`;
}
