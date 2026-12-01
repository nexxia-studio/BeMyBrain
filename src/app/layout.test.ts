// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

// next/font n'existe qu'au build de Next : polices factices.
vi.mock("next/font/google", () => ({
  Inter: () => ({ variable: "font-inter" }),
  Space_Grotesk: () => ({ variable: "font-space-grotesk" }),
}));

const cookieValue = vi.hoisted(() => ({
  value: undefined as string | undefined,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "NEXT_THEME" && cookieValue.value !== undefined
        ? { name, value: cookieValue.value }
        : undefined,
  }),
}));
vi.mock("next-intl/server", () => ({
  getLocale: async () => "fr",
  getTranslations: async () => (key: string) => key,
}));
vi.mock("next-intl", () => ({ NextIntlClientProvider: () => null }));

import type { ReactElement } from "react";

import RootLayout, { generateViewport } from "./layout";

describe("viewport de l'app", () => {
  it("Android redimensionne la page à l'ouverture du clavier (le tiroir d'ajout rapide reste visible)", async () => {
    cookieValue.value = undefined;
    expect((await generateViewport()).interactiveWidget).toBe(
      "resizes-content",
    );
  });

  it("mode système : theme-color par media et color-scheme des deux thèmes", async () => {
    cookieValue.value = undefined;
    const viewport = await generateViewport();
    expect(viewport.colorScheme).toBe("light dark");
    expect(viewport.themeColor).toEqual([
      { media: "(prefers-color-scheme: light)", color: "#E8ECF5" },
      { media: "(prefers-color-scheme: dark)", color: "#1C1E22" },
    ]);
  });

  it("thème forcé : valeur unique et color-scheme forcé", async () => {
    cookieValue.value = "dark";
    const viewport = await generateViewport();
    expect(viewport.colorScheme).toBe("dark");
    expect(viewport.themeColor).toBe("#1C1E22");
    cookieValue.value = "light";
    expect((await generateViewport()).colorScheme).toBe("light");
  });
});

describe("<html> du layout racine", () => {
  async function htmlProps(): Promise<Record<string, unknown>> {
    const tree = (await RootLayout({ children: null })) as ReactElement;
    return tree.props as Record<string, unknown>;
  }

  it("pose data-theme depuis le cookie", async () => {
    cookieValue.value = "dark";
    expect((await htmlProps())["data-theme"]).toBe("dark");
    cookieValue.value = "light";
    expect((await htmlProps())["data-theme"]).toBe("light");
  });

  it("sans cookie ou valeur inconnue : pas de data-theme (système)", async () => {
    cookieValue.value = undefined;
    expect((await htmlProps())["data-theme"]).toBeUndefined();
    cookieValue.value = "violet";
    expect((await htmlProps())["data-theme"]).toBeUndefined();
  });
});
