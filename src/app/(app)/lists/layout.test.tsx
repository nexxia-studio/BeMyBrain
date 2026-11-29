import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../../messages/fr.json";

const readSide = vi.hoisted(() => vi.fn());
const usePathname = vi.hoisted(() => vi.fn());
const redirect = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
);
const linkRendered = vi.hoisted(() => vi.fn());

vi.mock("@/lib/preferences", () => ({ readSide }));
vi.mock("next/navigation", () => ({ redirect, usePathname }));
// `/lists/wishlist` porte sa propre CSP : y entrer par une navigation côté client garderait celle du document
// d'origine (docs/gotchas.md). Le contrôle segmenté ne doit donc jamais passer par `next/link`.
vi.mock("next/link", () => ({
  default: () => {
    linkRendered();
    return null;
  },
}));

import ListsLayout from "./layout";

beforeEach(() => vi.clearAllMocks());

async function renderLayout(pathname: string) {
  readSide.mockResolvedValue("private");
  usePathname.mockReturnValue(pathname);
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      {await ListsLayout({ children: <p>contenu</p> })}
    </NextIntlClientProvider>,
  );
  return screen.getByRole("navigation", { name: "Listes" });
}

describe("layout de /lists", () => {
  it("rend la page côté Privé", async () => {
    await renderLayout("/lists/shopping");

    expect(screen.getByText("contenu")).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("côté Pro : renvoi vers l'accueil avant tout rendu, aucune donnée de liste", async () => {
    readSide.mockResolvedValue("pro");

    await expect(ListsLayout({ children: <p>courses</p> })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(redirect).toHaveBeenCalledWith("/dashboard");
  });

  it("les trois segments mènent aux trois routes, par de simples liens <a>", async () => {
    const nav = await renderLayout("/lists/shopping");

    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Courses", "/lists/shopping"],
      ["Wishlist", "/lists/wishlist"],
      ["Bucket List", "/lists/bucket"],
    ]);
    expect(links.every((a) => a.tagName === "A")).toBe(true);
    expect(linkRendered).not.toHaveBeenCalled();
  });

  it.each([
    ["/lists/shopping", "Courses"],
    ["/lists/wishlist", "Wishlist"],
    ["/lists/bucket", "Bucket List"],
  ])("sur %s, seul « %s » porte aria-current", async (pathname, label) => {
    const nav = await renderLayout(pathname);

    const current = within(nav)
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual([label]);
  });

  it("la pilule est bornée à la largeur des listes (max-w-3xl)", async () => {
    const nav = await renderLayout("/lists/shopping");

    expect(nav.className).toContain("max-w-3xl");
  });

  it("les zones tactiles font au moins 44 px", async () => {
    const nav = await renderLayout("/lists/shopping");

    for (const a of within(nav).getAllByRole("link")) {
      expect(a.className).toContain("min-h-11");
    }
  });
});
