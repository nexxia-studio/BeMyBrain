import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import type { WishlistItem } from "@/modules/wishlist/queries";

import messages from "../../../messages/fr.json";

import { WishlistRow } from "./WishlistRow";

function item(over: Partial<WishlistItem> = {}): WishlistItem {
  return {
    id: "w1",
    title: "AirPods Pro 2",
    url: null,
    imageUrl: null,
    brand: null,
    priceCents: 57900,
    priority: "medium",
    categoryId: "c-tech",
    purchasedAt: null,
    createdAt: new Date("2026-11-20T10:00:00Z"),
    ...over,
  };
}

/** Ligne de détails (prix, catégorie, priorité) : le parent de la catégorie. */
function renderDetails(over: Partial<WishlistItem>): HTMLElement {
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <WishlistRow
        item={item(over)}
        categoryLabel="Tech"
        failed={false}
        onToggle={vi.fn()}
      />
    </NextIntlClientProvider>,
  );
  const details = screen.getByText("Tech").parentElement;
  if (details === null) throw new Error("ligne de détails absente");
  return details;
}

describe("WishlistRow : marque", () => {
  it("affiche la marque avant le prix quand elle existe", () => {
    const texts = Array.from(renderDetails({ brand: "Apple" }).children).map(
      (c) => c.textContent,
    );
    expect(texts[0]).toBe("Apple");
    expect(texts[1]).toMatch(/579,00/);
  });

  it("n'affiche rien de plus sans marque", () => {
    const details = renderDetails({ brand: null });
    expect(screen.queryByText("Apple")).toBeNull();
    expect(details.firstElementChild?.textContent).toMatch(/579,00/);
  });
});
