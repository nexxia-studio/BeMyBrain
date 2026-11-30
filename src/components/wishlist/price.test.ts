import { describe, expect, it } from "vitest";

import { formatPrice, priceInputValue } from "./price";

// Les espaces insécables (U+00A0, U+202F) que produit Intl sont ramenés à une espace pour comparer.
const plain = (s: string) => s.replace(/[  ]/g, " ");

describe("price : centimes entiers, formatés à l'affichage seulement", () => {
  it("affiche 1990 centimes en euros selon la langue (fr)", () => {
    expect(plain(formatPrice(1990, "fr"))).toBe("19,90 €");
  });
  it("affiche 1990 centimes en euros selon la langue (en)", () => {
    expect(formatPrice(1990, "en")).toBe("€19.90");
  });
  it("garde les deux décimales d'un montant rond et d'un prix à zéro", () => {
    expect(plain(formatPrice(2000, "fr"))).toBe("20,00 €");
    expect(plain(formatPrice(0, "fr"))).toBe("0,00 €");
  });
  it("n'arrondit jamais : 1 centime et le plafond de 1 000 000 €", () => {
    expect(formatPrice(1, "en")).toBe("€0.01");
    expect(formatPrice(100_000_000, "en")).toBe("€1,000,000.00");
  });
  it("redonne la saisie en euros de la langue (virgule en fr, point en en)", () => {
    expect(priceInputValue(1990, "fr")).toBe("19,90");
    expect(priceInputValue(1990, "en")).toBe("19.90");
    expect(priceInputValue(5, "fr")).toBe("0,05");
    expect(priceInputValue(null, "fr")).toBe("");
  });
});
