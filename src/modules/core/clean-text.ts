// Nettoyage de libellé partagé (shopping, categories, bucket, wishlist) : logique pure, sans base, sans zod
// (importable côté client). La limite et la classe d'erreur sont celles de l'appelant.

export type CleanTextRules = {
  /** Longueur maximale en caractères NFC (comme char_length côté base, qui reçoit la forme NFC). */
  max: number;
  /** Erreur de paramètre refusé (type, caractère interdit, rien de visible). */
  invalid: () => Error;
  /** Erreur de longueur dépassée. */
  tooLong: () => Error;
};

/**
 * NFC, espaces réduits, bords retirés, U+00AD retiré. Refus (`invalid`) : pas une chaîne, caractère de
 * contrôle (\p{Cc}), caractère de format invisible (\p{Cf} : U+200B, inversions U+202E, isolats U+2066…) sauf
 * U+200D entre deux pictogrammes (emoji composé), texte sans aucun caractère visible. Trop long → `tooLong`.
 */
export function cleanText(value: unknown, rules: CleanTextRules): string {
  if (typeof value !== "string") throw rules.invalid();
  const clean = value
    .normalize("NFC")
    .replace(/\u00AD/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  // ZWJ entre deux pictogrammes (emoji composés) : conservé ; ailleurs il reste refusé (\p{Cf}).
  const withoutZwj = clean.replace(
    /(?<=\p{Extended_Pictographic}[\u{FE0F}\u{1F3FB}-\u{1F3FF}]*)\u200D(?=\p{Extended_Pictographic})/gu,
    "",
  );
  if (/[\p{Cc}\p{Cf}]/u.test(withoutZwj)) throw rules.invalid();
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(clean)) throw rules.invalid();
  if ([...clean].length > rules.max) throw rules.tooLong();
  return clean;
}
