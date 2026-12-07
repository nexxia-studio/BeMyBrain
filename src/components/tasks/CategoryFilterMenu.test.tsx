import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/fr.json";

const replace = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/tasks",
  useSearchParams: () => new URLSearchParams(),
}));

import { CategoryFilterMenu } from "./CategoryFilterMenu";

const NEXXIA = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
const SEO = "11111111-1111-4111-8111-111111111111";
const categories = [
  { id: SEO, name: "SEO", contextId: NEXXIA, context: "Nexxia" },
];

async function open() {
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <CategoryFilterMenu categories={categories} selected={null} />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Catégorie/ }));
  return screen.findByRole("menu");
}

beforeEach(() => vi.clearAllMocks());

describe("menu Catégorie", () => {
  it("« Gérer les catégories » en bas du menu mène aux Réglages", async () => {
    await open();

    expect(
      screen
        .getByRole("menuitem", { name: "Gérer les catégories" })
        .getAttribute("href"),
    ).toBe("/settings/categories");
  });

  it("choisir une catégorie écrit l'adresse par le routeur", async () => {
    await open();

    fireEvent.click(screen.getByRole("menuitemradio", { name: "SEO" }));

    expect(replace).toHaveBeenCalledWith(`/tasks?category=${SEO}`);
  });
});
