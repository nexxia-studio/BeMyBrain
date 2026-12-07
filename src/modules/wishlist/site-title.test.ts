import { describe, expect, it } from "vitest";

import { siteTitle } from "./site-title";

describe("siteTitle", () => {
  it("retire le préfixe www. du lien Rolex", () => {
    expect(
      siteTitle("https://www.rolex.com/watches/day-date/m228239-0033"),
    ).toBe("rolex.com");
  });

  it("passe les majuscules en minuscules", () => {
    expect(siteTitle("https://WWW.Example.COM/a")).toBe("example.com");
  });

  it("ne retire qu'un seul préfixe www.", () => {
    expect(siteTitle("https://www.www.example.com/")).toBe("www.example.com");
  });

  it("garde un sous-domaine qui n'est pas www", () => {
    expect(siteTitle("https://shop.example.com/")).toBe("shop.example.com");
  });

  it("convertit le punycode en Unicode", () => {
    expect(siteTitle("https://www.xn--bcher-kva.example/")).toBe(
      "bücher.example",
    );
  });

  it("rend l'IP littérale telle quelle", () => {
    expect(siteTitle("https://93.184.216.34/x")).toBe("93.184.216.34");
  });

  it("rend une chaîne vide pour un lien inanalysable ou un hôte vide", () => {
    expect(siteTitle("pas un lien")).toBe("");
    expect(siteTitle("https://www./")).toBe("");
  });
});
