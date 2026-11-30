import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyTheme, writeThemeCookie } from "./theme-cookie";

function setMeta(name: string, content: string, media?: string) {
  const meta = document.createElement("meta");
  meta.name = name;
  meta.content = content;
  if (media) meta.media = media;
  document.head.append(meta);
  return meta;
}

beforeEach(() => {
  document.documentElement.removeAttribute("data-theme");
  document.head.innerHTML = "";
});
afterEach(() => {
  document.cookie = "NEXT_THEME=; Path=/; Max-Age=0";
});

describe("cookie de thème (client)", () => {
  it("pose le cookie NEXT_THEME et data-theme à l'instant", () => {
    writeThemeCookie("dark");

    expect(document.cookie).toContain("NEXT_THEME=dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("Système retire data-theme", () => {
    document.documentElement.dataset.theme = "dark";

    writeThemeCookie("system");

    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    expect(document.cookie).toContain("NEXT_THEME=system");
  });

  it("n'ajoute Secure qu'en https (jsdom : http)", () => {
    const set = vi.spyOn(document, "cookie", "set");
    writeThemeCookie("light");
    expect(set.mock.calls[0]?.[0]).not.toContain("Secure");
    set.mockRestore();
  });

  it("aligne les balises theme-color et color-scheme sur le thème forcé", () => {
    const light = setMeta(
      "theme-color",
      "#E8ECF5",
      "(prefers-color-scheme: light)",
    );
    const dark = setMeta(
      "theme-color",
      "#1C1E22",
      "(prefers-color-scheme: dark)",
    );
    const scheme = setMeta("color-scheme", "light dark");

    applyTheme("dark");

    expect(light.content).toBe("#1C1E22");
    expect(dark.content).toBe("#1C1E22");
    expect(scheme.content).toBe("dark");
  });

  it("Système rend à chaque balise sa couleur par media", () => {
    const light = setMeta(
      "theme-color",
      "#1C1E22",
      "(prefers-color-scheme: light)",
    );
    const dark = setMeta(
      "theme-color",
      "#1C1E22",
      "(prefers-color-scheme: dark)",
    );
    const scheme = setMeta("color-scheme", "dark");

    applyTheme("system");

    expect(light.content).toBe("#E8ECF5");
    expect(dark.content).toBe("#1C1E22");
    expect(scheme.content).toBe("light dark");
  });
});
