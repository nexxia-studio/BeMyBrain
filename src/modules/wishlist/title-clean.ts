// Nettoyage du titre d'un aperçu de lien : fonction pure, sans réseau. Le titre reste modifiable dans le
// formulaire avant enregistrement ; ici on retire seulement le bruit courant des fiches produit.

const ACTION_PREFIX =
  /^(?:acheter|achetez|commander|commandez|buy|shop|order|kaufen|koop|kopen)\s+(?:(?:un|une|le|la|les|des|a|an|the|your)\s+|l['’]\s*)?(?:(?:modèle|modele|model)\s+)?/iu;

const COLORS = new Set(
  (
    "minuit midnight noir noire black blanc blanche white gris grise gray grey argent argenté silver or gold " +
    "rouge red bleu bleue blue vert verte green rose pink violet purple orange jaune yellow beige marron brown " +
    "lumière-stellaire starlight graphite titane titanium naturel natural crème cream anthracite bordeaux " +
    "turquoise sable sand ciel"
  ).split(" "),
);

const SEPARATORS = /\s+[-–—|·•]\s+/u;

const norm = (s: string) =>
  s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

function isColorWord(word: string): boolean {
  return COLORS.has(word.toLowerCase().replace(/[.,;:/]+$/u, ""));
}

// Variante en fin de segment séparé par une virgule : couleur seule, ou cote (« 80x28 cm », « 256 Go »).
function isVariantPart(part: string): boolean {
  const p = part.trim();
  if (p === "") return true;
  const words = p.split(/\s+/u);
  if (words.every(isColorWord)) return true;
  return (
    /\d/u.test(p) &&
    /^[\d\s.,x×/*-]+(?:cm|mm|m|l|kg|g|go|gb|to|tb|ml|cl)?$/iu.test(p)
  );
}

// Retire « .. », « … » (et blancs) en fin de titre. Boucle depuis la fin : aucun quantificateur imbriqué (ReDoS).
function stripTruncation(title: string): string {
  let end = title.length;
  while (end > 0 && /[\s.…]/u.test(title[end - 1])) end--;
  const tail = title.slice(end);
  return /\.\.|…/u.test(tail) ? title.slice(0, end) : title.trim();
}

/**
 * @param raw   titre brut (JSON-LD, og:title ou <title>)
 * @param hints noms du site (og:site_name, nom de domaine) à retirer du titre
 * @returns le nom du produit seul, ou null s'il ne reste rien
 */
export function cleanProductTitle(
  raw: string,
  hints: ReadonlyArray<string | null | undefined> = [],
  // `structured` : nom issu du JSON-LD, déjà propre ; on ne retire que le nom du site.
  { structured = false }: { structured?: boolean } = {},
): string | null {
  const sites = hints.map((h) => norm(h ?? "")).filter((h) => h.length >= 3);
  const isSite = (segment: string) => {
    const n = norm(segment);
    return (
      n !== "" &&
      sites.some(
        (s) => n === s || (n.startsWith(s) && n.length <= s.length + 4),
      )
    );
  };

  let title = raw.replace(/\s+/gu, " ").trim();

  // « Amazon.fr : Produit » : nom du site en tête, suivi de deux-points.
  const lead = /^([^:]{3,30}?)\s*:\s+(.+)$/u.exec(title);
  if (lead && (isSite(lead[1]) || /^[\w-]+\.[a-z.]{2,}$/iu.test(lead[1]))) {
    title = lead[2];
  }

  // Segments « - », « | » : on retire ceux qui sont le nom du site, puis on garde le premier.
  const segments = title
    .split(SEPARATORS)
    .map((s) => s.trim())
    .filter(Boolean);
  const kept = segments.filter((s) => !isSite(s));
  if (structured) {
    title = (kept.length > 0 ? kept : segments).join(" - ").trim();
    title = stripTruncation(title);
    return title === "" ? null : title;
  }
  title = (kept[0] ?? segments[0] ?? "").trim();

  title = title.replace(ACTION_PREFIX, "");

  // Variante en suffixe après virgule : « BILLY Bibliothèque, blanc, 80x28x106 cm ».
  const parts = title.split(/\s*,\s+/u);
  while (parts.length > 1 && isVariantPart(parts[parts.length - 1]))
    parts.pop();
  title = parts.join(", ");

  // Couleur en fin de titre sans séparateur : « AirPods Max 2 Minuit » (deux mots restent au moins).
  let words = title.split(" ");
  // Pas de retrait si le titre contient « de », « en », « d' »… : « vin rouge », « bague en or » sont des noms.
  const hasPreposition = words
    .slice(0, -1)
    .some((w) => /^(?:de|du|des|en|d['’].*|of|in|with|avec|au|aux)$/iu.test(w));
  while (
    !hasPreposition &&
    words.length > 2 &&
    isColorWord(words[words.length - 1])
  )
    words = words.slice(0, -1);
  title = words.join(" ");

  // Troncature du site (« Minuit.. », « … ») et ponctuation de fin.
  title = stripTruncation(title)
    .replace(/[\s,;:|–—-]+$/u, "")
    .trim();
  return title === "" ? null : title;
}
