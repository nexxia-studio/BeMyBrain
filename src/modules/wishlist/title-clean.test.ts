import { describe, expect, it } from "vitest";

import { cleanProductTitle } from "./title-clean";

describe("cleanProductTitle", () => {
  it.each([
    // [titre reçu, indices de site, attendu]
    ["Acheter un modèle AirPods Max 2 - Minuit..", ["Apple"], "AirPods Max 2"],
    [
      "Acheter un modèle AirPods Max 2 - Minuit - Apple (BE)",
      ["Apple", "apple"],
      "AirPods Max 2",
    ],
    ["Buy AirPods Max 2 - Midnight - Apple", ["Apple"], "AirPods Max 2"],
    [
      "Amazon.fr : Apple AirPods Max (2e génération) - Minuit",
      ["Amazon.fr", "amazon"],
      "Apple AirPods Max (2e génération)",
    ],
    [
      "Nike Sportswear AIR MAX 90 - Baskets basses - white/black | Zalando",
      ["Zalando"],
      "Nike Sportswear AIR MAX 90",
    ],
    [
      "Apple AirPods Max 2 Minuit - Casque sans fil - Casque - Fnac",
      ["Fnac"],
      "Apple AirPods Max 2 Minuit",
    ],
    [
      "Sony WH-1000XM5 Noir - Coolblue - Avant 23:59, demain chez vous",
      ["Coolblue"],
      "Sony WH-1000XM5 Noir",
    ],
    [
      "BILLY Bibliothèque, blanc, 80x28x106 cm - IKEA",
      ["IKEA"],
      "BILLY Bibliothèque",
    ],
    ["Achetez la Nintendo Switch 2", [], "Nintendo Switch 2"],
  ])("« %s » devient « %s »", (raw, hints, expected) => {
    expect(cleanProductTitle(raw, hints)).toBe(expected);
  });

  it("laisse un titre propre tel quel, virgule légitime comprise", () => {
    expect(cleanProductTitle("Casque audio & micro")).toBe(
      "Casque audio & micro",
    );
    expect(cleanProductTitle("Casque audio, sans fil")).toBe(
      "Casque audio, sans fil",
    );
  });

  it("ne confond pas un produit qui commence par le nom du site avec le site", () => {
    expect(
      cleanProductTitle("Apple AirPods Max 2 - Minuit - Apple", ["Apple"]),
    ).toBe("Apple AirPods Max 2");
  });

  it("une couleur n'est retirée qu'après un séparateur, jamais comme mot nu", () => {
    expect(cleanProductTitle("Rouge", [])).toBe("Rouge");
    expect(cleanProductTitle("Table noir", [])).toBe("Table noir");
    expect(cleanProductTitle("Coffret thé vert")).toBe("Coffret thé vert");
    expect(cleanProductTitle("Thé vert matcha")).toBe("Thé vert matcha");
    expect(cleanProductTitle("Lampe, noir")).toBe("Lampe");
    expect(cleanProductTitle("Lampe / noir")).toBe("Lampe");
    expect(cleanProductTitle("Lampe - noir - Site", ["Site"])).toBe("Lampe");
    expect(cleanProductTitle("Lampe | noir")).toBe("Lampe");
    expect(cleanProductTitle("Lampe – noir")).toBe("Lampe");
  });

  it("rend null s'il ne reste rien", () => {
    expect(cleanProductTitle("   ", [])).toBeNull();
    expect(cleanProductTitle("Apple", ["Apple"])).toBe("Apple");
  });

  it("ne retire pas une couleur qui fait partie du nom", () => {
    expect(cleanProductTitle("Bouteille de vin rouge")).toBe(
      "Bouteille de vin rouge",
    );
    expect(cleanProductTitle("Bague en or")).toBe("Bague en or");
    expect(cleanProductTitle("Boîte d'or")).toBe("Boîte d'or");
  });

  it("nom structuré (JSON-LD) : seul le nom du site est retiré", () => {
    const opts = { structured: true };
    expect(
      cleanProductTitle(
        "Harry Potter - Tome 1 - L'école des sorciers",
        [],
        opts,
      ),
    ).toBe("Harry Potter - Tome 1 - L'école des sorciers");
    expect(cleanProductTitle("Johnnie Walker Black", [], opts)).toBe(
      "Johnnie Walker Black",
    );
    expect(cleanProductTitle("Lampe - Site", ["Site"], opts)).toBe("Lampe");
    expect(cleanProductTitle("BILLY Bibliothèque, blanc", [], opts)).toBe(
      "BILLY Bibliothèque, blanc",
    );
  });

  it.each([false, true])(
    "reste borné sur une longue suite de points (structured=%s)",
    (structured) => {
      const start = performance.now();
      cleanProductTitle("a" + ".".repeat(1990) + "x", [], { structured });
      cleanProductTitle("Sac" + ".".repeat(1990), [], { structured });
      expect(performance.now() - start).toBeLessThan(50);
    },
  );

  it("retire la troncature « .. » et « … » de fin", () => {
    expect(cleanProductTitle("Lampe..")).toBe("Lampe");
    expect(cleanProductTitle("Lampe …", [], { structured: true })).toBe(
      "Lampe",
    );
    expect(cleanProductTitle("Lampe v1.")).toBe("Lampe v1.");
  });
});
