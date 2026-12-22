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
const sectionHeader = vi.hoisted(() => ({
  value: null as string | null,
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) =>
      name === "x-bmb-csp-section" ? sectionHeader.value : null,
  }),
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

import { CspSectionGuard } from "@/components/csp/CspSectionGuard";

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

describe("marqueur de section sur <html>", () => {
  async function htmlProps(): Promise<Record<string, unknown>> {
    const tree = (await RootLayout({ children: null })) as ReactElement;
    return tree.props as Record<string, unknown>;
  }

  it.each(["lists", "default"])(
    "pose data-csp-section=%s quand le proxy l'a transmis",
    async (value) => {
      sectionHeader.value = value;
      expect((await htmlProps())["data-csp-section"]).toBe(value);
    },
  );

  it.each([null, "", "Lists", "autre"])(
    "aucun attribut sans en-tête ou pour la valeur %s",
    async (value) => {
      sectionHeader.value = value;
      expect((await htmlProps())["data-csp-section"]).toBeUndefined();
    },
  );
});

describe("garde-fou de section", () => {
  async function bodyChildren(): Promise<unknown[]> {
    const tree = (await RootLayout({ children: null })) as ReactElement;
    const html = tree.props as { children: ReactElement[] };
    const body = html.children.find((c) => c.type === "body") as ReactElement;
    return [body.props as { children: unknown }].flatMap((b) =>
      [b.children].flat(),
    );
  }
  const hasGuard = (nodes: unknown[]) =>
    nodes.some((n) => (n as ReactElement)?.type === CspSectionGuard);

  it.each(["lists", "default"])("rendu avec la valeur valide %s", async (v) => {
    sectionHeader.value = v;
    expect(hasGuard(await bodyChildren())).toBe(true);
  });

  it.each([null, "", "Lists", "autre"])(
    "non rendu sans en-tête ou pour la valeur %s",
    async (v) => {
      sectionHeader.value = v;
      expect(hasGuard(await bodyChildren())).toBe(false);
    },
  );
});
