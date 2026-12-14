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

function renderRow(over: Partial<WishlistItem>) {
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
  return (
    document.querySelector("[id]:not([id=''])") && screen.getByText("Tech")
  );
}

describe("WishlistRow : marque", () => {
  it("affiche la marque avant le prix quand elle existe", () => {
    const category = renderRow({ brand: "Apple" });
    const meta = category!.parentElement!;
    const texts = Array.from(meta.children).map((c) => c.textContent);
    expect(texts[0]).toBe("Apple");
    expect(texts[1]).toMatch(/579,00/);
  });

  it("n'affiche rien de plus sans marque", () => {
    const category = renderRow({ brand: null });
    expect(screen.queryByText("Apple")).toBeNull();
    expect(category!.parentElement!.firstElementChild!.textContent).toMatch(
      /579,00/,
    );
  });
});
