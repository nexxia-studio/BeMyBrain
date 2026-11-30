import { describe, expect, it } from "vitest";

import { THEME_COLOR, THEME_COLOR_DARK } from "@/lib/theme";
import {
  THEME_COOKIE,
  dataThemeFor,
  parseThemePreference,
  serializeThemeCookie,
  themeColorFor,
} from "@/lib/theme-preference";

describe("préférence de thème", () => {
  it("nomme le cookie NEXT_THEME", () => {
    expect(THEME_COOKIE).toBe("NEXT_THEME");
  });

  it.each([
    ["light", "light"],
    ["dark", "dark"],
    ["system", "system"],
  ] as const)("lit %s dans le cookie", (raw, expected) => {
    expect(parseThemePreference(raw)).toBe(expected);
  });

  it("retombe sur système sans cookie, vide ou inconnu", () => {
    expect(parseThemePreference(undefined)).toBe("system");
    expect(parseThemePreference("")).toBe("system");
    expect(parseThemePreference("sepia")).toBe("system");
    expect(parseThemePreference("DARK")).toBe("system");
  });

  it("pose data-theme seulement quand le thème est forcé", () => {
    expect(dataThemeFor("light")).toBe("light");
    expect(dataThemeFor("dark")).toBe("dark");
    expect(dataThemeFor("system")).toBeUndefined();
  });

  it("donne une couleur unique si forcé, une liste par media en mode système", () => {
    expect(themeColorFor("light")).toBe(THEME_COLOR);
    expect(themeColorFor("dark")).toBe(THEME_COLOR_DARK);
    expect(themeColorFor("system")).toEqual([
      { media: "(prefers-color-scheme: light)", color: THEME_COLOR },
      { media: "(prefers-color-scheme: dark)", color: THEME_COLOR_DARK },
    ]);
  });

  it("sérialise le cookie sur un an, Lax, Secure seulement en https", () => {
    expect(serializeThemeCookie("dark", false)).toBe(
      "NEXT_THEME=dark; Path=/; Max-Age=31536000; SameSite=Lax",
    );
    expect(serializeThemeCookie("system", true)).toBe(
      "NEXT_THEME=system; Path=/; Max-Age=31536000; SameSite=Lax; Secure",
    );
  });
});
