import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "../../../messages/fr.json";
import { CategoryChip } from "./CategoryChip";
import type { ProSpace } from "./ClientChip";
import type { CategoryOption } from "./quick-add-refs";

const NEXXIA: ProSpace = { id: "n", name: "Nexxia" };
const TRUSTUP: ProSpace = { id: "t", name: "Trustup" };
const category = (
  id: string,
  name: string,
  space: ProSpace,
): CategoryOption => ({
  id,
  name,
  contextId: space.id,
  context: space.name,
});
const CATEGORIES = [
  category("1", "SEO", NEXXIA),
  category("2", "Design", NEXXIA),
  category("3", "Référencement", TRUSTUP),
];

function renderChip(
  props: Partial<React.ComponentProps<typeof CategoryChip>> = {},
) {
  const onChange = vi.fn();
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <CategoryChip
        value={null}
        onChange={onChange}
        disabled={false}
        emptyLabel="label"
        loadCategories={async () => CATEGORIES}
        createCategory={vi.fn()}
        proSpaces={[NEXXIA, TRUSTUP]}
        spaceId={null}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return { onChange };
}

async function open() {
  fireEvent.click(screen.getByRole("button", { name: /^Catégorie :/ }));
  const search = await screen.findByRole("searchbox");
  await screen.findByRole("button", { name: "Aucune" });
  return search;
}

describe("pastille Catégorie", () => {
  it("espace fixé : seulement ses catégories, dans leur ordre", async () => {
    renderChip({ spaceId: NEXXIA.id });
    await open();

    const names = screen
      .getAllByRole("button")
      .map((b) => b.textContent)
      .filter((text) =>
        ["SEO", "Design", "Référencement"].includes(text ?? ""),
      );
    expect(names).toEqual(["SEO", "Design"]);
  });

  it("espace non fixé : toutes les catégories, groupées par espace", async () => {
    renderChip();
    await open();

    expect(screen.getByText("Nexxia")).toBeTruthy();
    expect(screen.getByText("Trustup")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Référencement" })).toBeTruthy();
  });

  it("« Gérer les catégories » en bas du menu mène aux Réglages", async () => {
    renderChip();
    await open();

    expect(
      screen
        .getByRole("link", { name: "Gérer les catégories" })
        .getAttribute("href"),
    ).toBe("/settings/categories");
  });

  it("« Aucune » retire la catégorie", async () => {
    const { onChange } = renderChip({ value: CATEGORIES[0]! });
    await open();

    fireEvent.click(screen.getByRole("button", { name: "Aucune" }));

    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("espace non fixé, nom inconnu : une ligne « Créer » par espace Pro, aucune active", async () => {
    renderChip();
    const search = await open();

    fireEvent.change(search, { target: { value: "Blog" } });

    const creates = screen.getAllByRole("button", {
      name: /^Créer la catégorie « Blog »/,
    });
    expect(creates.map((c) => c.textContent)).toEqual([
      "Créer la catégorie « Blog » dans Nexxia",
      "Créer la catégorie « Blog » dans Trustup",
    ]);
    for (const create of creates) {
      expect(create.hasAttribute("data-highlighted")).toBe(false);
    }
  });

  it("créer choisit la catégorie créée", async () => {
    const createCategory = vi.fn(async (name: string, space: ProSpace) => ({
      ok: true as const,
      option: category("9", name, space),
    }));
    const { onChange } = renderChip({ createCategory, spaceId: TRUSTUP.id });
    const search = await open();
    fireEvent.change(search, { target: { value: "Blog" } });

    fireEvent.click(screen.getByRole("button", { name: /dans Trustup$/ }));

    await vi.waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(category("9", "Blog", TRUSTUP)),
    );
  });
});
