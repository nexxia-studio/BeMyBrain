/**
 * Jeu de référence du classement des souhaits : titres, marques et catégories de pages tels qu'on les lit en vrai,
 * avec la clé attendue. Le classement doit en ranger au moins 90 % comme attendu (spec BRAIN-106, critères).
 */
import type { WishlistCategoryKey } from "./classify";

export type CategoryReferenceItem = {
  lang: "fr" | "en";
  expected: WishlistCategoryKey;
  title?: string;
  brand?: string;
  category?: string;
};

const fr = (
  expected: WishlistCategoryKey,
  title: string,
  extra: Pick<CategoryReferenceItem, "brand" | "category"> = {},
): CategoryReferenceItem => ({ lang: "fr", expected, title, ...extra });
const en = (
  expected: WishlistCategoryKey,
  title: string,
  extra: Pick<CategoryReferenceItem, "brand" | "category"> = {},
): CategoryReferenceItem => ({ lang: "en", expected, title, ...extra });

export const CATEGORY_REFERENCE_SET: readonly CategoryReferenceItem[] = [
  // tech
  fr("tech", "AirPods Pro 2", { brand: "Apple" }),
  fr("tech", "iPhone 16 Pro 256 Go"),
  fr("tech", "Casque Bluetooth à réduction de bruit", { brand: "Sony" }),
  fr("tech", "MacBook Air 13 pouces M3"),
  fr("tech", "Écran 27 pouces 4K"),
  fr("tech", "Manette sans fil", { brand: "Xbox" }),
  fr("tech", "Liseuse Kindle Paperwhite"),
  en("tech", "Samsung Galaxy S25 Ultra"),
  en("tech", "Wireless noise cancelling headphones", {
    brand: "Bose",
    category: "Electronics > Audio > Headphones",
  }),
  en("tech", "iPad Air 11-inch"),
  en("tech", "Mechanical keyboard", { brand: "Logitech" }),
  en("tech", "PlayStation 5 console"),
  // home
  fr("home", "Aspirateur balai sans fil", { brand: "Dyson" }),
  fr("home", "Canapé d'angle 4 places"),
  fr("home", "Lampe de bureau à LED"),
  fr("home", "Tapis berbère 200 x 300"),
  fr("home", "Matelas 160 x 200"),
  fr("home", "Étagère murale en chêne"),
  en("home", "Floor lamp with linen shade"),
  en("home", "Velvet cushion cover set"),
  en("home", "Robot vacuum cleaner"),
  en("home", "Standing desk", {
    category: "Home & Garden > Furniture > Desks",
  }),
  // kitchen
  fr("kitchen", "Machine à café expresso", { brand: "Nespresso" }),
  fr("kitchen", "Robot pâtissier", { brand: "KitchenAid" }),
  fr("kitchen", "Poêle antiadhésive 28 cm"),
  fr("kitchen", "Set de couteaux de cuisine"),
  fr("kitchen", "Cocotte en fonte", { brand: "Le Creuset" }),
  fr("kitchen", "Air fryer 5 L"),
  en("kitchen", "Stand mixer in empire red"),
  en("kitchen", "Chef's knife 20 cm"),
  en("kitchen", "Electric kettle"),
  en("kitchen", "Cast iron casserole", {
    category: "Home & Garden > Kitchen & Dining",
  }),
  // clothing
  fr("clothing", "Robe en lin"),
  fr("clothing", "Baskets blanches en cuir"),
  fr("clothing", "Jean slim délavé"),
  fr("clothing", "Manteau en laine"),
  fr("clothing", "Day-Date", { brand: "Rolex" }),
  fr("clothing", "Montre automatique", { brand: "Tissot" }),
  fr("clothing", "Sac à main en cuir"),
  en("clothing", "Linen shirt"),
  en("clothing", "Leather ankle boots"),
  en("clothing", "Speedmaster Moonwatch", { brand: "Omega" }),
  en("clothing", "Classic watch", {
    category: "Apparel & Accessories > Jewelry > Watches",
  }),
  en("clothing", "Merino wool sweater"),
  // beautyHealth
  fr("beautyHealth", "Eau de parfum 50 ml"),
  fr("beautyHealth", "Sérum visage à la vitamine C"),
  fr("beautyHealth", "Sèche-cheveux ionique"),
  fr("beautyHealth", "Brosse à dents électrique", { brand: "Oral-B" }),
  fr("beautyHealth", "Rasoir électrique"),
  en("beautyHealth", "Hydrating face moisturizer"),
  en("beautyHealth", "Massage gun"),
  en("beautyHealth", "Vitamin D supplement"),
  // sport
  fr("clothing", "Chaussures de running", { brand: "Nike" }),
  fr("sport", "Tapis de yoga antidérapant"),
  fr("sport", "Raquette de padel"),
  fr("sport", "Montre GPS de course", { brand: "Garmin" }),
  fr("sport", "Haltères réglables"),
  fr("sport", "Vélo gravel en carbone"),
  en("sport", "Adjustable dumbbells"),
  en("sport", "Tennis racket"),
  en("sport", "Snowboard bindings"),
  en("sport", "Hiking tent 2 person"),
  // leisureCulture
  fr("leisureCulture", "Le Seigneur des anneaux, coffret intégrale"),
  fr("leisureCulture", "Jeu de société coopératif"),
  fr("leisureCulture", "Guitare acoustique"),
  fr("leisureCulture", "Vinyle édition limitée"),
  fr("leisureCulture", "Boîte de construction", { brand: "Lego" }),
  fr("leisureCulture", "Puzzle 1000 pièces"),
  en("leisureCulture", "Hardcover novel"),
  en("leisureCulture", "Nintendo game cartridge", { category: "Video Games" }),
  en("leisureCulture", "Watercolor paint set"),
  en("leisureCulture", "Concert ticket"),
  // travel
  fr("travel", "Valise cabine rigide"),
  fr("travel", "Sac de voyage 40 L"),
  fr("travel", "Adaptateur de voyage universel"),
  fr("travel", "Guide de voyage Japon"),
  en("travel", "Carry-on luggage", { brand: "Samsonite" }),
  en("travel", "Packing cubes set"),
  en("travel", "Travel pillow"),
  // gifts
  fr("gifts", "Carte cadeau 50 €"),
  fr("gifts", "Coffret cadeau week-end"),
  fr("gifts", "Bouquet de fleurs séchées"),
  en("gifts", "Gift card"),
  en("gifts", "Gift basket with chocolates"),
  en("gifts", "Personalised wedding gift"),
  // other
  // titres longs et bruités de boutiques
  fr("travel", "Samsonite Proxis Spinner 55 cm, Valise cabine extensible"),
  fr("tech", "Apple AirPods Pro 2 (USB-C) – Blanc"),
  fr("kitchen", "Nespresso Vertuo Next Machine à café capsules, Noir"),
  fr("leisureCulture", "LEGO Technic 42143 Ferrari Daytona SP3"),
  fr("kitchen", "Le Creuset Cocotte en fonte ronde 24 cm"),
  fr("tech", "Samsung Galaxy Watch7 44 mm Bluetooth, Montre connectée, Argent"),
  fr("home", "IKEA KALLAX Étagère, blanc, 77x147 cm"),
  fr("home", "Dyson V15 Detect Absolute Aspirateur balai sans fil"),
  fr("beautyHealth", "Parfum Sauvage Eau de Toilette 100 ml, Dior"),
  fr("leisureCulture", "One Piece – Tome 105, Édition originale, Manga"),
  fr("gifts", "Wonderbox Coffret cadeau – Séjour gourmand pour deux"),
  fr("sport", "Quechua MH100 Tente de randonnée 2 personnes"),
  fr("clothing", "Levi's 501 Original Fit Jeans homme, Bleu délavé"),
  en("sport", "Garmin Forerunner 265 Running Smartwatch, Black"),
  en("kitchen", "KitchenAid Artisan Series 5 Quart Tilt-Head Stand Mixer"),
  en("beautyHealth", "CeraVe Moisturizing Cream for Normal to Dry Skin, 454 g"),
  en("travel", "Rimowa Essential Cabin Suitcase 55 cm, Black"),
  en("gifts", "Personalised Engraved Wooden Gift Box"),
  en("home", "Bougie parfumée, cire de soja, 180 g"),
  fr("home", "Bougie parfumée à la vanille"),
  fr("other", "Porte-clés en cuir"),
  fr("other", "Parapluie pliant"),
  en("other", "Folding umbrella"),
  en("other", "Leather keychain"),
  fr("other", "Bidule"),
  en("other", "Thingamajig"),
  fr("other", "Réf. 48-2231-B"),
];
