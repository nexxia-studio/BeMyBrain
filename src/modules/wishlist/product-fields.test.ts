import { describe, expect, it } from "vitest";

import {
  isMarketplaceHost,
  parsePreviewPrice,
  pickBrand,
  pickCategory,
  pickOffersPrice,
  previewBrand,
} from "./product-fields";

describe("parsePreviewPrice", () => {
  it.each([
    ["579.00", 57900],
    ["19,90", 1990],
    ["19,9", 1990],
    ["19", 1900],
    [" 12.5 ", 1250],
    [579, 57900],
    [19.9, 1990],
    ["1000000", 100_000_000],
  ])("lit %j comme %d centimes", (value, cents) => {
    expect(parsePreviewPrice(value)).toBe(cents);
  });

  it.each([
    "1e3",
    "-5",
    "12.345",
    "0",
    "0,00",
    "2000000",
    "1000000.01",
    "",
    "  ",
    "1 299,00",
    "1.299,00",
    "€19",
    "١٢",
    {},
    [],
    null,
    undefined,
    0,
    -5,
    1e3 * 1e6,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    1e-7,
    1e21,
    -0,
    0.1 + 0.2,
    true,
  ])("refuse %j sans exception", (value) => {
    expect(parsePreviewPrice(value)).toBeNull();
  });
});

describe("pickOffersPrice", () => {
  const product = (extra: Record<string, unknown>) => extra;

  it("lit une offre objet en euro", () => {
    expect(
      pickOffersPrice(
        product({ offers: { price: "579.00", priceCurrency: "EUR" } }),
      ),
    ).toBe(57900);
  });

  it("ignore la casse de la devise", () => {
    expect(
      pickOffersPrice(product({ offers: { price: 5, priceCurrency: "eur" } })),
    ).toBe(500);
  });

  it("prend la première offre en euro d'un tableau (USD puis EUR)", () => {
    expect(
      pickOffersPrice(
        product({
          offers: [
            { price: "10", priceCurrency: "USD" },
            { price: "9,50", priceCurrency: "EUR" },
          ],
        }),
      ),
    ).toBe(950);
  });

  it("refuse une seule offre en USD", () => {
    expect(
      pickOffersPrice(
        product({ offers: [{ price: "10", priceCurrency: "USD" }] }),
      ),
    ).toBeNull();
  });

  it("AggregateOffer : lowPrice quand price manque", () => {
    expect(
      pickOffersPrice(
        product({
          offers: {
            "@type": "AggregateOffer",
            lowPrice: "49.90",
            priceCurrency: "EUR",
          },
        }),
      ),
    ).toBe(4990);
  });

  it("AggregateOffer : price avant lowPrice", () => {
    expect(
      pickOffersPrice(
        product({
          offers: {
            "@type": "AggregateOffer",
            price: "60",
            lowPrice: "49.90",
            priceCurrency: "EUR",
          },
        }),
      ),
    ).toBe(6000);
  });

  it("devise du Product à défaut de celle de l'offre", () => {
    expect(
      pickOffersPrice(
        product({ priceCurrency: "EUR", offers: { price: "12" } }),
      ),
    ).toBe(1200);
    expect(
      pickOffersPrice(
        product({ priceCurrency: "USD", offers: { price: "12" } }),
      ),
    ).toBeNull();
  });

  it("la devise de l'offre l'emporte sur celle du Product", () => {
    expect(
      pickOffersPrice(
        product({
          priceCurrency: "EUR",
          offers: { price: "12", priceCurrency: "USD" },
        }),
      ),
    ).toBeNull();
  });

  it("sans devise : pas de prix", () => {
    expect(pickOffersPrice(product({ offers: { price: "12" } }))).toBeNull();
  });

  it("ne lit que les 10 premières offres", () => {
    const offers = [
      ...Array.from({ length: 10 }, () => ({
        price: "1",
        priceCurrency: "USD",
      })),
      { price: "1", priceCurrency: "EUR" },
    ];
    expect(pickOffersPrice(product({ offers }))).toBeNull();
  });

  it("refuse sans exception : pas d'offre, offre absurde, prix objet", () => {
    expect(pickOffersPrice(product({}))).toBeNull();
    expect(pickOffersPrice(product({ offers: "x" }))).toBeNull();
    expect(pickOffersPrice(product({ offers: [null, 3, []] }))).toBeNull();
    expect(
      pickOffersPrice(product({ offers: { price: {}, priceCurrency: "EUR" } })),
    ).toBeNull();
    expect(
      pickOffersPrice(
        product({ offers: { price: "0", priceCurrency: "EUR" } }),
      ),
    ).toBeNull();
  });
});

describe("pickBrand", () => {
  it("lit une chaîne, un objet { name } et un tableau (premier)", () => {
    expect(pickBrand({ brand: "Apple" })).toBe("Apple");
    expect(pickBrand({ brand: { "@type": "Brand", name: "Apple" } })).toBe(
      "Apple",
    );
    expect(pickBrand({ brand: ["Apple", "Beats"] })).toBe("Apple");
    expect(pickBrand({ brand: [{ name: "Apple" }] })).toBe("Apple");
  });

  it("refuse le reste", () => {
    expect(pickBrand({})).toBeNull();
    expect(pickBrand({ brand: "  " })).toBeNull();
    expect(pickBrand({ brand: 12 })).toBeNull();
    expect(pickBrand({ brand: {} })).toBeNull();
    expect(pickBrand({ brand: [] })).toBeNull();
    expect(pickBrand({ brand: { name: {} } })).toBeNull();
  });
});

describe("pickCategory", () => {
  it("lit une chaîne ou le premier d'un tableau", () => {
    expect(pickCategory({ category: "Casques" })).toBe("Casques");
    expect(pickCategory({ category: ["Casques", "Audio"] })).toBe("Casques");
  });

  it("ignore une chaîne de plus de 200 caractères", () => {
    expect(pickCategory({ category: "a".repeat(201) })).toBeNull();
    expect(pickCategory({ category: "a".repeat(200) })).toBe("a".repeat(200));
  });

  it("refuse le reste", () => {
    expect(pickCategory({})).toBeNull();
    expect(pickCategory({ category: 3 })).toBeNull();
    expect(pickCategory({ category: {} })).toBeNull();
    expect(pickCategory({ category: [] })).toBeNull();
    expect(pickCategory({ category: " " })).toBeNull();
  });
});

describe("isMarketplaceHost", () => {
  it.each([
    "amazon.fr",
    "www.amazon.com.be",
    "www.amazon.co.uk",
    "smile.amazon.de",
    "fnac.com",
    "www.fnac.be",
    "bol.com",
    "www.bol.com",
    "zalando.be",
    "www.zalando.fr",
    "coolblue.be",
    "WWW.Coolblue.NL",
    "www.amazon.fr.",
  ])("%s est une place de marché", (host) => {
    expect(isMarketplaceHost(host)).toBe(true);
  });

  it.each([
    "notamazon.fr",
    "amazon.example.com",
    "amazon",
    "amazon.fr.attacker.com",
    "example.com",
    "apple.com",
    "mybol.com",
    "bol.com.evil.net",
    "bol.fr",
    "fnac.example.org",
    "amazon-shop.fr",
    "",
  ])("%s n'en est pas une", (host) => {
    expect(isMarketplaceHost(host)).toBe(false);
  });
});

describe("previewBrand", () => {
  it("nettoie et rend la marque", () => {
    expect(previewBrand("  Apple  ")).toBe("Apple");
  });

  it("coupe à 60 points de code sans casser un graphème", () => {
    expect(previewBrand("a".repeat(61))).toBe("a".repeat(60));
    const family = "👨‍👩‍👧";
    const out = previewBrand("a".repeat(58) + family);
    expect(out).toBe("a".repeat(58));
    expect(previewBrand("a".repeat(55) + family)).toBe("a".repeat(55) + family);
  });

  it("ne lit que 200 caractères avant nettoyage", () => {
    expect(previewBrand("a".repeat(500))).toBe("a".repeat(60));
    // Le caractère de contrôle au-delà de 200 n'est jamais vu.
    expect(previewBrand("a".repeat(200) + "\u0007")).toBe("a".repeat(60));
  });

  it("refuse un caractère de contrôle, le vide et un non-texte", () => {
    expect(previewBrand("App\u0007le")).toBeNull();
    expect(previewBrand("")).toBeNull();
    expect(previewBrand("   ")).toBeNull();
    expect(previewBrand(null)).toBeNull();
  });
});

describe("clés héritées dans le JSON-LD", () => {
  it("__proto__ et constructor ne donnent ni prix, ni marque, ni catégorie", () => {
    const product = JSON.parse(
      '{"__proto__": {"brand": "Piège", "category": "tech", "offers": {"price": "10", "priceCurrency": "EUR"}}, "constructor": {"name": "Piège"}}',
    ) as Record<string, unknown>;

    const picked = [
      pickOffersPrice(product),
      pickBrand(product),
      pickCategory(product),
    ];

    expect(picked).toEqual([null, null, null]);
  });
});
