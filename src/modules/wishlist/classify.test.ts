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

  it("l'expression la plus longue l'emporte sur le mot seul", () => {
    expect(c(null, "Maillot de bain").key).toBe("clothing"); // « maillot » seul = sport
    expect(c(null, "Batterie externe").key).toBe("tech");
    expect(c(null, "Tapis de yoga").key).toBe("sport"); // « tapis » seul = home
    expect(c(null, "Apple Watch Series 10").key).toBe("tech"); // « watch » seul = clothing
    expect(c(null, "Montre GPS de course").key).toBe("sport");
    expect(c(null, "Carte cadeau").key).toBe("gifts");
  });

  it("cherche dans le titre seul, la marque seulement si le titre ne donne rien", () => {
    expect(c(null, "Chaussures de running", "Nike").key).toBe("clothing");
    expect(c(null, "Day-Date", "Rolex").key).toBe("clothing");
    expect(c(null, "Coffret", "Lego").key).toBe("leisureCulture");
    expect(c(null, "Coffret", "Lego").source).toBe("keywords");
    // aucune expression à cheval entre titre et marque
    expect(c(null, "Tapis", "de yoga").key).toBe("home");
  });

  it("faux positifs connus", () => {
    expect(c(null, "Magic Keyboard").key).toBe("tech");
    expect(["leisureCulture", "other"]).toContain(
      c(null, "One Piece Vol. 105").key,
    );
    expect(c(null, "Four person tent").key).toBe("sport");
    expect(["leisureCulture", "other"]).toContain(
      c(null, "Un polar nordique").key,
    );
    expect(c(null, "Ring Video Doorbell").key).not.toBe("clothing");
    expect(c(null, "Console d'entrée en chêne").key).not.toBe("tech");
    expect(c(null, "Écran solaire").key).toBe("beautyHealth");
    expect(c(null, "Ballerines plates").key).toBe("clothing");
    expect(c(null, "One-piece swimsuit").key).toBe("clothing");
    expect(c(null, "Maillot une pièce").key).toBe("clothing");
    expect(c(null, "Laundry basket").key).not.toBe("clothing");
    expect(c(null, "Train électrique").key).not.toBe("travel");
    expect(c(null, "Jeu de draps").key).not.toBe("leisureCulture");
    expect(c(null, "Storage box").key).not.toBe("gifts");
    expect(c(null, "Fin de série")).toEqual({
      key: "other",
      source: "fallback",
    });
    expect(c(null, "Hair brush").key).not.toBe("leisureCulture");
    expect(c(null, "Pull-up bar").key).toBe("sport");
    expect(c(null, "Pull en laine").key).toBe("clothing");
    expect(c(null, "Magic the Gathering booster").key).toBe("leisureCulture");
    expect(c(null, "Batterie de cuisine").key).toBe("kitchen");
    expect(c(null, "Batterie électronique").key).toBe("leisureCulture");
    expect(c(null, "Billet de train").key).toBe("travel");
    expect(c(null, "Cave à vin").key).toBe("kitchen");
    expect(c(null, "Tapis de souris").key).toBe("tech");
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
