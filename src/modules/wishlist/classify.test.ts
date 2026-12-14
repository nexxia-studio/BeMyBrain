import { describe, expect, it } from "vitest";

import { classifyWishlistCategory } from "./classify";

const c = (
  category?: string | null,
  title?: string | null,
  brand?: string | null,
) => classifyWishlistCategory({ category, title, brand });

describe("classifyWishlistCategory", () => {
  it("range les exemples de la spec", () => {
    expect(c("Electronics > Headphones")).toEqual({
      key: "tech",
      source: "category",
    });
    expect(c(null, "AirPods Pro 2")).toEqual({
      key: "tech",
      source: "keywords",
    });
    expect(c(null, "Robe en lin").key).toBe("clothing");
    expect(c(null, "Day-Date", "Rolex")).toEqual({
      key: "clothing",
      source: "keywords",
    });
    expect(c(null, "Truc", null)).toEqual({ key: "other", source: "fallback" });
  });

  it("lit le dernier segment d'un chemin, puis le chemin entier", () => {
    expect(c("Electronics > Audio > Headphones").key).toBe("tech");
    expect(c("Apparel & Accessories > Jewelry > Watches").key).toBe("clothing");
    expect(c("Home & Garden > Kitchen & Dining").key).toBe("kitchen");
    expect(c("Sports / Fitness / Yoga").key).toBe("sport");
    // dernier segment inconnu : le chemin entier décide
    expect(c("Electronics > Zorglub").key).toBe("tech");
  });

  it("la catégorie l'emporte sur le titre ; sans résultat, le titre prend le relais", () => {
    expect(c("Electronics", "Robe en lin")).toEqual({
      key: "tech",
      source: "category",
    });
    expect(c("Zorglub", "Robe en lin")).toEqual({
      key: "clothing",
      source: "keywords",
    });
  });

  it("l'expression la plus longue l'emporte", () => {
    expect(c(null, "Apple Watch Series 10").key).toBe("tech");
    expect(c(null, "Montre en acier").key).toBe("clothing");
    expect(c(null, "Carte cadeau").key).toBe("gifts");
  });

  it("ignore casse et accents, gère les pluriels simples", () => {
    expect(c(null, "ÉCOUTEURS SANS FIL").key).toBe("tech");
    expect(c(null, "Chaussures").key).toBe("clothing");
    expect(c(null, "Watches").key).toBe("clothing");
    expect(c(null, "Bijoux fantaisie").key).toBe("clothing");
  });

  it("ne lève rien sur une entrée vide, nulle ou très longue", () => {
    expect(c()).toEqual({ key: "other", source: "fallback" });
    expect(c("", "", "")).toEqual({ key: "other", source: "fallback" });
    expect(c(null, null, null).key).toBe("other");
    const long = "x".repeat(1_000_000);
    expect(c(long, long, long).key).toBe("other");
    // seuls les 2000 premiers caractères comptent
    expect(c(null, `${"a ".repeat(1000)}iphone`).key).toBe("other");
  });
});
