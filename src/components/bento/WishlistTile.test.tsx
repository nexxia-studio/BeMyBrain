import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { buildDashboard } from "@/modules/dashboard/tiles";

import messages from "../../../messages/fr.json";

const linkRendered = vi.hoisted(() => vi.fn());
// `/lists/wishlist` a sa propre CSP : entrée par rechargement complet, jamais `next/link`.
vi.mock("next/link", () => ({
  default: () => {
    linkRendered();
    return null;
  },
}));

import { WishlistTile } from "./WishlistTile";

const PERSO = {
  id: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  name: "Perso",
  color: "neutral",
} as const;

function wishlistTile() {
  const tile = buildDashboard({
    side: "private",
    contexts: [PERSO],
    selected: [PERSO.id],
  }).tiles.find((t) => t.id === "wishlist");
  if (!tile) throw new Error("tuile wishlist absente");
  return tile;
}

function renderTile(count: number | null) {
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <WishlistTile tile={wishlistTile()} count={count} />
    </NextIntlClientProvider>,
  );
  return screen.getByTestId("tile-wishlist");
}

describe("tuile Wishlist", () => {
  it("affiche le nombre de souhaits non achetés", () => {
    const tile = renderTile(5);

    expect(within(tile).getByTestId("wishlist-count").textContent).toBe("5");
    expect(within(tile).getByText("envies à acheter")).toBeTruthy();
  });

  it("accorde le libellé au singulier", () => {
    const tile = renderTile(1);

    expect(within(tile).getByText("envie à acheter")).toBeTruthy();
  });

  it("vide : état vide compact, sans chiffre, le tap ouvre quand même la liste", () => {
    const tile = renderTile(0);

    expect(within(tile).queryByTestId("wishlist-count")).toBeNull();
    expect(within(tile).getByText("Rien dans la liste.")).toBeTruthy();
    expect(within(tile).getByRole("link").getAttribute("href")).toBe(
      "/lists/wishlist",
    );
  });

  it("un tap ouvre /lists/wishlist par un simple <a>, zone de 44 px, sans next/link", () => {
    const tile = renderTile(3);

    const link = within(tile).getByRole("link");
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/lists/wishlist");
    expect(link.className).toContain("min-h-11");
    expect(linkRendered).not.toHaveBeenCalled();
  });

  it("lecture en échec : un message, aucun lien", () => {
    const tile = renderTile(null);

    expect(within(tile).getByRole("status").textContent).toContain(
      "Wishlist indisponible",
    );
    expect(within(tile).queryByRole("link")).toBeNull();
  });
});
