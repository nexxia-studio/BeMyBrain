import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/fr.json";

const replace = vi.hoisted(() => vi.fn());
let currentSearch = "";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/tasks",
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

import { ClientFilterMenu } from "./ClientFilterMenu";

const NEXXIA = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
const TRUSTUP = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const clients = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Gemology",
    contextId: NEXXIA,
    context: "Nexxia",
    parentId: null,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Sitemap",
    contextId: NEXXIA,
    context: "Nexxia",
    parentId: "11111111-1111-4111-8111-111111111111",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    name: "Viniz",
    contextId: TRUSTUP,
    context: "Trustup",
    parentId: null,
  },
];

function renderMenu(selected: string | null = null, list = clients) {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <ClientFilterMenu clients={list} selected={selected} />
    </NextIntlClientProvider>,
  );
}

async function open() {
  fireEvent.click(screen.getByRole("button", { name: /^Client/ }));
  return screen.findByRole("menu");
}

beforeEach(() => {
  vi.clearAllMocks();
  currentSearch = "";
});

describe("menu Client", () => {
  it("propose Tous, les clients groupés par espace, marque en retrait, et Sans client", async () => {
    renderMenu();
    await open();

    const names = screen
      .getAllByRole("menuitemradio")
      .map((i) => i.textContent);
    expect(names).toEqual([
      "Tous",
      "Gemology",
      "Sitemap",
      "Viniz",
      "Sans client",
    ]);
    expect(screen.getByText("Nexxia")).toBeTruthy();
    expect(screen.getByText("Trustup")).toBeTruthy();
  });

  it("choisir un client écrit l'adresse par le routeur, sans toucher aux cookies", async () => {
    const cookieSet = vi.spyOn(document, "cookie", "set");
    const cookieGet = vi.spyOn(document, "cookie", "get");
    currentSearch = "completed=1";
    renderMenu();
    await open();

    fireEvent.click(screen.getByRole("menuitemradio", { name: "Viniz" }));

    expect(replace).toHaveBeenCalledWith(
      "/tasks?completed=1&client=33333333-3333-4333-8333-333333333333",
    );
    expect(cookieSet).not.toHaveBeenCalled();
    expect(cookieGet).not.toHaveBeenCalled();
    cookieSet.mockRestore();
    cookieGet.mockRestore();
  });

  it("« Sans client » écrit « none », « Tous » retire le paramètre", async () => {
    currentSearch = "client=33333333-3333-4333-8333-333333333333";
    renderMenu("33333333-3333-4333-8333-333333333333");
    await open();

    fireEvent.click(screen.getByRole("menuitemradio", { name: "Sans client" }));
    expect(replace).toHaveBeenLastCalledWith("/tasks?client=none");
  });

  it("« Tous » retire le filtre de l'adresse", async () => {
    currentSearch = "client=33333333-3333-4333-8333-333333333333";
    renderMenu("33333333-3333-4333-8333-333333333333");
    await open();

    fireEvent.click(screen.getByRole("menuitemradio", { name: "Tous" }));
    expect(replace).toHaveBeenLastCalledWith("/tasks");
  });

  it("« Gérer les clients » en bas du menu mène aux Réglages", async () => {
    renderMenu();
    await open();

    expect(
      screen
        .getByRole("menuitem", { name: "Gérer les clients" })
        .getAttribute("href"),
    ).toBe("/settings/clients");
  });

  it("la pastille porte le nom du client filtré", () => {
    renderMenu("33333333-3333-4333-8333-333333333333");
    expect(screen.getByRole("button", { name: "Client : Viniz" })).toBeTruthy();
  });
});
