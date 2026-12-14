// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  BRAND_MAX,
  cleanBrand,
  cleanTitle,
  parseAddInput,
  parseLink,
  parsePriceCents,
  parsePriority,
  parseUpdateInput,
  TITLE_MAX,
} from "./schemas";

const CATEGORY = "0b9c1a4e-6f6e-4c52-9a52-0a1b2c3d4e5f";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code ?? "autre";
  }
  return "ok";
}

describe("parsePriceCents (euros saisis → centimes, sans flottant)", () => {
  it.each([
    ["19,90", 1990],
    ["19.9", 1990],
    ["19.90", 1990],
    ["19", 1900],
    ["0", 0],
    ["0,05", 5],
    ["0.5", 50],
    ["007,10", 710],
    ["1000000", 100000000],
    ["1000000.00", 100000000],
    ["0,29", 29],
    ["1.15", 115],
  ])("« %s » devient %i centimes", (input, cents) => {
    expect(parsePriceCents(input)).toBe(cents);
  });

  it.each([
    ["notation scientifique", "1e3"],
    ["négatif", "-5"],
    ["signe plus", "+5"],
    ["trois décimales", "1,234"],
    ["séparateur de milliers (espace)", "1 000"],
    ["séparateur de milliers (virgule puis point)", "1,000.50"],
    ["séparateur de milliers (point puis virgule)", "1.000,50"],
    ["deux séparateurs", "1.2.3"],
    ["virgule finale", "19,"],
    ["point initial", ".5"],
    ["vide", ""],
    ["espaces autour", " 19 "],
    ["espace insécable", "19 "],
    ["chiffres arabes-indiens", "١٩"],
    ["chiffres pleine chasse", "１９"],
    ["devise", "19€"],
    ["hexadécimal", "0x10"],
    ["Infinity", "Infinity"],
    ["NaN", "NaN"],
    ["au-dessus de 1 000 000 €", "1000000.01"],
    ["huit chiffres", "10000000"],
    ["nombre JS (flottant)", 19.9],
    ["entier JS", 19],
    ["null", null],
    ["tableau", ["19"]],
  ])("refuse : %s", (_cas, value) => {
    expect(codeOf(() => parsePriceCents(value))).toBe("invalid_price");
  });
});

describe("parseLink", () => {
  it("accepte un lien https et le rend canonique", () => {
    expect(parseLink("https://exemple.com/produit?id=1")).toBe(
      "https://exemple.com/produit?id=1",
    );
    expect(parseLink("HTTPS://Exemple.com")).toBe("https://exemple.com/");
  });

  it("refuse http://, javascript:, data:, ftp:, sans schéma", () => {
    for (const bad of [
      "http://exemple.com",
      "javascript:alert(1)",
      "data:text/html,x",
      "ftp://exemple.com",
      "exemple.com",
      "//exemple.com",
    ]) {
      expect(
        codeOf(() => parseLink(bad)),
        bad,
      ).toBe("invalid_url");
    }
  });

  it("refuse des identifiants dans l'URL", () => {
    expect(codeOf(() => parseLink("https://user:pass@exemple.com"))).toBe(
      "invalid_url",
    );
    expect(codeOf(() => parseLink("https://user@exemple.com"))).toBe(
      "invalid_url",
    );
  });

  it("refuse les caractères de contrôle, espaces internes et caractères de format", () => {
    for (const bad of [
      "https://exemple.com/\u0000",
      "https://exemple.com/a\nb",
      "https://exemple.com/a b",
      "https://exemple.com/\u200B",
      "https://exemple.com/\u202E",
    ]) {
      expect(
        codeOf(() => parseLink(bad)),
        JSON.stringify(bad),
      ).toBe("invalid_url");
    }
  });

  it("refuse une URL non analysable et un hôte vide", () => {
    expect(codeOf(() => parseLink("https://"))).toBe("invalid_url");
    expect(codeOf(() => parseLink("https://exemple .com"))).toBe("invalid_url");
  });

  it("2048 caractères au plus, mesurés sur la forme stockée", () => {
    const base = "https://exemple.com/";
    expect(() =>
      parseLink(base + "a".repeat(2048 - base.length)),
    ).not.toThrow();
    expect(codeOf(() => parseLink(base + "a".repeat(2049 - base.length)))).toBe(
      "invalid_url",
    );
    // « é » s'encode en 6 caractères dans le href : la forme stockée dépasse
    expect(codeOf(() => parseLink(base + "é".repeat(400)))).toBe("invalid_url");
  });

  it("refuse un non-texte", () => {
    for (const bad of [42, null, undefined, {}]) {
      expect(codeOf(() => parseLink(bad))).toBe("invalid_url");
    }
  });
});

describe("parsePriority", () => {
  it("accepte high, medium, someday", () => {
    for (const p of ["high", "medium", "someday"]) {
      expect(parsePriority(p)).toBe(p);
    }
  });

  it("refuse le reste", () => {
    for (const bad of ["low", "HIGH", "", null, 1, undefined]) {
      expect(codeOf(() => parsePriority(bad))).toBe("invalid_params");
    }
  });
});

describe("cleanTitle", () => {
  it("garde 120 caractères et refuse le 121e", () => {
    expect(cleanTitle("a".repeat(TITLE_MAX))).toHaveLength(120);
    expect(codeOf(() => cleanTitle("a".repeat(121)))).toBe("title_too_long");
  });

  it("refuse contrôle, caractère de format, vide", () => {
    for (const bad of ["a\u0007b", "a\u200Bb", "", "   ", 12, null]) {
      expect(codeOf(() => cleanTitle(bad))).toBe("invalid_params");
    }
  });
});

describe("cleanBrand", () => {
  it("nettoie, garde 60 caractères et refuse le 61e", () => {
    expect(cleanBrand("  Nike   Air ")).toBe("Nike Air");
    expect(cleanBrand("a".repeat(BRAND_MAX))).toHaveLength(60);
    expect(codeOf(() => cleanBrand("a".repeat(61)))).toBe("brand_too_long");
  });

  it("refuse contrôle, caractère de format, non-texte", () => {
    for (const bad of ["a\u0007b", "a\u200Bb", 12]) {
      expect(codeOf(() => cleanBrand(bad))).toBe("invalid_params");
    }
  });
});

describe("marque dans parseAddInput / parseUpdateInput", () => {
  it("ajout : marque nettoyée gardée", () => {
    expect(parseAddInput({ title: "X", brand: "  Nike " })).toEqual({
      title: "X",
      brand: "Nike",
    });
  });

  it.each([[null], [""], ["   "], [undefined]])(
    "ajout : %j équivaut à pas de marque (champ omis)",
    (brand) => {
      expect(parseAddInput({ title: "X", brand })).toEqual({ title: "X" });
    },
  );

  it("ajout : 61 caractères → brand_too_long, contrôle → invalid_params", () => {
    expect(
      codeOf(() => parseAddInput({ title: "X", brand: "a".repeat(61) })),
    ).toBe("brand_too_long");
    expect(codeOf(() => parseAddInput({ title: "X", brand: "a\u0007" }))).toBe(
      "invalid_params",
    );
    expect(codeOf(() => parseAddInput({ title: "X", brand: 5 }))).toBe(
      "invalid_params",
    );
  });

  it("modification : null et chaîne vide effacent, une valeur est nettoyée", () => {
    expect(parseUpdateInput({ brand: null })).toEqual({ brand: null });
    expect(parseUpdateInput({ brand: "" })).toEqual({ brand: null });
    expect(parseUpdateInput({ brand: "  " })).toEqual({ brand: null });
    expect(parseUpdateInput({ brand: " Sony " })).toEqual({ brand: "Sony" });
  });

  it("modification : 61 caractères → brand_too_long", () => {
    expect(codeOf(() => parseUpdateInput({ brand: "a".repeat(61) }))).toBe(
      "brand_too_long",
    );
  });
});

describe("parseAddInput", () => {
  it("accepte le minimum : un titre", () => {
    expect(parseAddInput({ title: "  Casque  " })).toEqual({
      title: "Casque",
    });
  });

  it("convertit prix et lien, garde priorité et catégorie", () => {
    expect(
      parseAddInput({
        title: "Casque",
        url: "https://exemple.com/a",
        price: "19,90",
        priority: "high",
        categoryId: CATEGORY,
      }),
    ).toEqual({
      title: "Casque",
      url: "https://exemple.com/a",
      priceCents: 1990,
      priority: "high",
      categoryId: CATEGORY,
    });
  });

  it("null équivaut à absent pour lien et prix", () => {
    expect(parseAddInput({ title: "X", url: null, price: null })).toEqual({
      title: "X",
    });
  });

  it.each([
    "workspaceId",
    "workspace_id",
    "kind",
    "id",
    "purchasedAt",
    "purchased_at",
    "imageUrl",
    "image_url",
    "priceCents",
    "price_cents",
    "createdAt",
  ])("refuse le champ %s", (field) => {
    expect(codeOf(() => parseAddInput({ title: "X", [field]: "y" }))).toBe(
      "invalid_params",
    );
  });

  it("refuse un lien http:// à l'enregistrement", () => {
    expect(
      codeOf(() => parseAddInput({ title: "X", url: "http://exemple.com" })),
    ).toBe("invalid_url");
  });

  it("refuse une catégorie qui n'est pas un uuid, et une entrée qui n'est pas un objet", () => {
    expect(
      codeOf(() => parseAddInput({ title: "X", categoryId: "pas-un-uuid" })),
    ).toBe("invalid_params");
    for (const bad of [null, "x", [], 3]) {
      expect(codeOf(() => parseAddInput(bad))).toBe("invalid_params");
    }
  });
});

describe("parseUpdateInput", () => {
  it("null efface lien et prix", () => {
    expect(parseUpdateInput({ url: null, price: null })).toEqual({
      url: null,
      priceCents: null,
    });
  });

  it("modifie un seul champ", () => {
    expect(parseUpdateInput({ priority: "someday" })).toEqual({
      priority: "someday",
    });
  });

  it("refuse une modification vide", () => {
    expect(codeOf(() => parseUpdateInput({}))).toBe("invalid_params");
  });

  it.each(["workspaceId", "kind", "id", "purchasedAt", "imageUrl"])(
    "refuse le champ %s",
    (field) => {
      expect(codeOf(() => parseUpdateInput({ title: "X", [field]: "y" }))).toBe(
        "invalid_params",
      );
    },
  );
});
