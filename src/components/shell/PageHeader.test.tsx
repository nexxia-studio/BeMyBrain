import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/fr.json";

const loadContextFilter = vi.hoisted(() => vi.fn());

vi.mock("@/lib/context-filter", () => ({ loadContextFilter }));
vi.mock("@/lib/preferences-actions", () => ({ setContextSelection: vi.fn() }));

import { PageHeader } from "./PageHeader";

const TRUSTUP = { id: "6f1c2b9e-3a4d-4e5f-8a7b-1c2d3e4f5a6b", name: "Trustup" };
const NEXXIA = { id: "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d", name: "Nexxia" };

async function renderHeader(contextFilter?: boolean) {
  // Composant serveur asynchrone : on attend son rendu avant de le monter.
  const element = await PageHeader({ title: "Tableau de bord", contextFilter });
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      {element}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("en-tête de page", () => {
  it("affiche les contrôles propres à la page à côté du titre, à toutes les largeurs", async () => {
    loadContextFilter.mockResolvedValue(null);
    const element = await PageHeader({
      title: "To-do",
      actions: <button type="button">Terminées</button>,
    });

    render(
      <NextIntlClientProvider locale="fr" messages={messages}>
        {element}
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("button", { name: "Terminées" })).toBeTruthy();
  });

  it("place les filtres de la page après le filtre d'espace ; inertes et masqués pendant le chargement", async () => {
    loadContextFilter.mockResolvedValue(null);
    const element = await PageHeader({
      title: "To-do",
      filters: <button type="button">Client</button>,
      filterInert: true,
    });

    render(
      <NextIntlClientProvider locale="fr" messages={messages}>
        {element}
      </NextIntlClientProvider>,
    );

    const holder = screen.getByTestId("page-header-filters");
    expect(holder.hasAttribute("inert")).toBe(true);
    expect(holder.classList.contains("invisible")).toBe(true);
    expect(holder.getAttribute("aria-hidden")).toBe("true");
  });

  it("rend le titre de page en h1", async () => {
    loadContextFilter.mockResolvedValue(null);

    await renderHeader();

    expect(
      screen.getByRole("heading", { level: 1, name: "Tableau de bord" }),
    ).toBeTruthy();
  });

  it("place la pastille du filtre d'espace à côté du titre quand le côté a un choix", async () => {
    loadContextFilter.mockResolvedValue({
      side: "pro",
      contexts: [TRUSTUP, NEXXIA],
      selected: [TRUSTUP.id],
    });

    await renderHeader();

    expect(
      screen.getByRole("button", { name: /Espaces affichés/ }).textContent,
    ).toContain("Trustup");
  });

  it("pendant un chargement, la pastille garde sa place mais est invisible, inerte et masquée aux lecteurs d'écran", async () => {
    loadContextFilter.mockResolvedValue({
      side: "pro",
      contexts: [TRUSTUP, NEXXIA],
      selected: [TRUSTUP.id],
    });
    const element = await PageHeader({
      title: "Tableau de bord",
      filterInert: true,
    });

    const { container } = render(
      <NextIntlClientProvider locale="fr" messages={messages}>
        {element}
      </NextIntlClientProvider>,
    );

    expect(
      screen.queryByRole("button", { name: /Espaces affichés/ }),
    ).toBeNull();
    const trigger = container.querySelector("button");
    expect(trigger?.textContent).toContain("Trustup");
    const holder = trigger?.closest("[inert]");
    expect(holder).not.toBeNull();
    expect(holder?.getAttribute("aria-hidden")).toBe("true");
    expect(holder?.classList.contains("invisible")).toBe(true);
  });

  it("hors chargement, la pastille reste utilisable", async () => {
    loadContextFilter.mockResolvedValue({
      side: "pro",
      contexts: [TRUSTUP, NEXXIA],
      selected: [TRUSTUP.id],
    });

    await renderHeader();

    const trigger = screen.getByRole("button", { name: /Espaces affichés/ });
    expect(trigger.closest("[inert]")).toBeNull();
    expect(trigger.closest("[aria-hidden]")).toBeNull();
  });

  it("n'affiche aucune pastille quand le côté a moins de deux espaces", async () => {
    loadContextFilter.mockResolvedValue(null);

    await renderHeader();

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("n'affiche pas la pastille sur une page sans contenu par espace (réglages), sans lire le filtre", async () => {
    loadContextFilter.mockResolvedValue({
      side: "pro",
      contexts: [TRUSTUP, NEXXIA],
      selected: [TRUSTUP.id],
    });

    await renderHeader(false);

    expect(
      screen.queryByRole("button", { name: /Espaces affichés/ }),
    ).toBeNull();
    expect(loadContextFilter).not.toHaveBeenCalled();
  });
});
