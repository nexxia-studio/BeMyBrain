// @vitest-environment node
import { describe, expect, it } from "vitest";

import { cleanText } from "./clean-text";

class Invalid extends Error {}
class TooLong extends Error {}
const rules = (max: number) => ({
  max,
  invalid: () => new Invalid(),
  tooLong: () => new TooLong(),
});
const kindOf = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (e) {
    return e instanceof Invalid
      ? "invalid"
      : e instanceof TooLong
        ? "too_long"
        : "autre";
  }
};

describe("cleanText (nettoyage de libellé partagé)", () => {
  it("retire les bords, réduit les espaces, normalise en NFC", () => {
    expect(cleanText("  Mes   envies \t", rules(40))).toBe("Mes envies");
    expect(cleanText("é", rules(40))).toBe("é");
  });

  it("la limite et les erreurs viennent de l'appelant (caractères, pas UTF-16)", () => {
    expect(cleanText("a".repeat(5), rules(5))).toBe("aaaaa");
    expect(kindOf(() => cleanText("a".repeat(6), rules(5)))).toBe("too_long");
    expect(cleanText("🎁".repeat(5), rules(5))).toBe("🎁".repeat(5));
  });

  it.each([
    ["vide", ""],
    ["espaces seuls", "   "],
    ["contrôle", "a\u0007b"],
    ["NUL", "a\u0000b"],
    ["largeur nulle", "a​b"],
    ["inversion bidirectionnelle", "a‮b"],
    ["isolat", "a⁦b"],
    ["ZWJ hors pictogrammes", "a‍b"],
    ["aucun caractère visible", "­"],
    ["nombre", 42],
    ["null", null],
  ])("refuse : %s", (_cas, value) => {
    expect(kindOf(() => cleanText(value, rules(40)))).toBe("invalid");
  });

  it("garde un emoji composé et retire U+00AD", () => {
    const family = "Famille 👨‍👩‍👧";
    expect(cleanText(family, rules(40))).toBe(family);
    expect(cleanText("Ca­deaux", rules(40))).toBe("Cadeaux");
  });
});
