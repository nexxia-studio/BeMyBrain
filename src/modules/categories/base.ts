// Jeux de catégories de base (spec « Q5 »), un par liste. Les clés sont stables : elles sont stockées en base
// (`list_categories.key`, 40 caractères au plus) et servent de clé de traduction
// (`categories.base.<kind>.<key>` dans messages/). L'ordre du tableau donne la position. « other » est
// toujours la dernière du jeu et ne se supprime pas (garde du module et policy DELETE de 0016).
// Fichier sans zod ni base : importable côté client.

export const CATEGORY_KINDS = ["wishlist", "bucket"] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export const OTHER_KEY = "other";

export const BASE_CATEGORY_KEYS = {
  wishlist: [
    "tech",
    "home",
    "kitchen",
    "clothing",
    "beautyHealth",
    "sport",
    "leisureCulture",
    "travel",
    "gifts",
    OTHER_KEY,
  ],
  bucket: [
    "travel",
    "adventureSport",
    "cultureDiscovery",
    "gastronomy",
    "learning",
    "familyFriends",
    "personalProjects",
    OTHER_KEY,
  ],
} as const satisfies Record<CategoryKind, readonly string[]>;

export function isCategoryKind(value: unknown): value is CategoryKind {
  return (CATEGORY_KINDS as readonly unknown[]).includes(value);
}
