import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import type { ClientRow, ClientSpace } from "@/modules/clients/screen";

import messages from "../../../messages/fr.json";
import type { ClientActions } from "./ClientForm";
import { ClientList } from "./ClientList";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

const row = (over: Partial<ClientRow> & Pick<ClientRow, "id" | "name">) =>
  ({
    contextId: "s-nexxia",
    parentId: null,
    archived: false,
    parentName: null,
    brandCount: 0,
    openTaskCount: 0,
    ...over,
  }) satisfies ClientRow;

const actions: ClientActions = {
  create: vi.fn(),
  update: vi.fn(),
  archive: vi.fn(),
  unarchive: vi.fn(),
};

function setup(spaces: ClientSpace[]) {
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <ClientList spaces={spaces} actions={actions} />
    </NextIntlClientProvider>,
  );
}

const NEXXIA: ClientSpace = {
  id: "s-nexxia",
  name: "Nexxia",
  clients: [
    row({
      id: "c-helo",
      name: "HElo Cosmetics",
      brandCount: 2,
      openTaskCount: 3,
    }),
    row({
      id: "c-gem",
      name: "Gemology",
      parentId: "c-helo",
      parentName: "HElo Cosmetics",
      openTaskCount: 1,
    }),
    row({
      id: "c-ouate",
      name: "Ouate",
      parentId: "c-helo",
      parentName: "HElo Cosmetics",
      archived: true,
    }),
    row({ id: "c-zeta", name: "Zeta" }),
  ],
};

describe("ClientList", () => {
  it("montre les marques sous leur parent, avec les tâches ouvertes en légende", () => {
    setup([NEXXIA]);

    const brands = screen.getByRole("list", {
      name: "Marques de HElo Cosmetics",
    });
    expect(within(brands).getByText("Gemology")).toBeTruthy();
    expect(within(brands).getByText("1 tâche ouverte")).toBeTruthy();
    expect(screen.getByText("3 tâches ouvertes")).toBeTruthy();
    expect(screen.getByText("Aucune tâche ouverte")).toBeTruthy();
  });

  it("cache les archivés jusqu'à l'interrupteur « Archivés »", () => {
    setup([NEXXIA]);

    expect(screen.queryByText(/Ouate/)).toBeNull();
    const toggle = screen.getByRole("switch", { name: "Archivés" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/Ouate/).textContent).toContain("archivé");
  });

  it("espace sans client : état vide avec « Ajouter un client »", () => {
    setup([{ id: "s-trust", name: "Trustup", clients: [] }]);

    expect(screen.getByText("Aucun client dans Trustup")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Ajouter un client" }),
    ).toBeTruthy();
  });

  it("une section par espace, dans l'ordre reçu", () => {
    setup([NEXXIA, { id: "s-trust", name: "Trustup", clients: [] }]);

    const titles = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(titles).toEqual(["Nexxia", "Trustup"]);
  });

  it("aucun espace Pro : message simple", () => {
    setup([]);

    expect(screen.getByText("Aucun espace Pro pour l'instant.")).toBeTruthy();
  });

  it("toucher une ligne ouvre la feuille d'édition", () => {
    setup([NEXXIA]);

    fireEvent.click(screen.getByRole("button", { name: /Zeta/ }));

    expect(
      screen.getByRole("dialog", { name: "Modifier le client" }),
    ).toBeTruthy();
    expect((screen.getByLabelText("Nom") as HTMLInputElement).value).toBe(
      "Zeta",
    );
  });
});
