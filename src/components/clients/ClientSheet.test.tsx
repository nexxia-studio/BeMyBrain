import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import type { ClientRow, ClientSpace } from "@/modules/clients/screen";

import messages from "../../../messages/fr.json";
import type { ClientActions } from "./ClientForm";
import { ClientSheet, type SheetTarget } from "./ClientSheet";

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

const HELO = row({ id: "c-helo", name: "HElo Cosmetics", brandCount: 1 });
const GEMOLOGY = row({
  id: "c-gem",
  name: "Gemology",
  parentId: "c-helo",
  parentName: "HElo Cosmetics",
  archived: true,
});
const ALPHA = row({ id: "c-alpha", name: "Alpha" });
const BRAND = row({
  id: "c-brand",
  name: "Origine",
  parentId: "c-helo",
  parentName: "HElo Cosmetics",
});
const ARCHIVED_PARENT = row({ id: "c-arch", name: "Ancien", archived: true });
const OTHER_SPACE = row({
  id: "c-trust",
  name: "Trustclient",
  contextId: "s-trustup",
});
const ALL = [ALPHA, HELO, GEMOLOGY, BRAND, ARCHIVED_PARENT, OTHER_SPACE];
const NEXXIA: ClientSpace = {
  id: "s-nexxia",
  name: "Nexxia",
  clients: ALL.filter((c) => c.contextId === "s-nexxia"),
};

function setup(target: SheetTarget, actions: Partial<ClientActions> = {}) {
  const full: ClientActions = {
    create: vi.fn(async () => ({ ok: true as const, result: {} })),
    update: vi.fn(async () => ({ ok: true as const, result: {} })),
    archive: vi.fn(async () => ({ ok: true as const, result: {} })),
    unarchive: vi.fn(async () => ({ ok: true as const, result: {} })),
    ...actions,
  };
  const onDone = vi.fn();
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <ClientSheet
        open
        onOpenChange={vi.fn()}
        target={target}
        clients={ALL}
        actions={full}
        onDone={onDone}
        finalFocus={{ current: null }}
      />
    </NextIntlClientProvider>,
  );
  return { actions: full, onDone };
}

const create: SheetTarget = { mode: "create", space: NEXXIA };

describe("ClientSheet", () => {
  it("le label du menu parent ne l'enveloppe pas (nom accessible sans les options)", () => {
    setup(create);

    const select = screen.getByLabelText("Client parent") as HTMLSelectElement;
    const label = select.labels?.[0];

    expect(label?.textContent).toBe("Client parent");
    expect(label?.contains(select)).toBe(false);
  });

  it("propose comme parent les clients du même espace, actifs et sans parent", () => {
    setup(create);

    const select = screen.getByLabelText("Client parent");
    const options = within(select).getAllByRole("option");

    expect(options.map((o) => o.textContent)).toEqual([
      "Aucun",
      "Alpha",
      "HElo Cosmetics",
    ]);
  });

  it("n'offre pas le client lui-même ni de parent à un client qui a des marques", () => {
    setup({ mode: "edit", space: NEXXIA, client: HELO });

    expect(screen.queryByLabelText("Client parent")).toBeNull();
    expect(
      screen.getByText(
        "Ce client a des marques : il ne peut pas devenir une marque.",
      ),
    ).toBeTruthy();
  });

  it("dit de donner un nom quand on crée avec un nom vide, sans rien appeler", () => {
    const { actions } = setup(create);

    fireEvent.click(screen.getByRole("button", { name: "Créer" }));

    expect(screen.getByRole("alert").textContent).toBe("Donne un nom.");
    expect(screen.getByLabelText("Nom").getAttribute("aria-describedby")).toBe(
      screen.getByRole("alert").id,
    );
    expect(actions.create).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Nom"), { target: { value: "O" } });

    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByLabelText("Nom").getAttribute("aria-describedby"),
    ).toBeNull();
  });

  it("crée un client avec l'espace et le parent désignés par leur nom", async () => {
    const { actions, onDone } = setup(create);

    fireEvent.change(screen.getByLabelText("Nom"), {
      target: { value: "Ouate" },
    });
    fireEvent.change(screen.getByLabelText("Client parent"), {
      target: { value: "c-helo" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Créer" }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(actions.create).toHaveBeenCalledWith({
      name: "Ouate",
      context: "Nexxia",
      parent: "HElo Cosmetics",
    });
  });

  it("nom pris par un archivé : propose « Désarchiver Gemology » avec le nom de la liste chargée", async () => {
    const { actions, onDone } = setup(create, {
      create: vi.fn(async () => ({
        ok: false as const,
        code: "client_name_taken" as const,
        archived: true,
        id: "c-gem",
      })),
    });

    fireEvent.change(screen.getByLabelText("Nom"), {
      target: { value: "gemology" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Créer" }));
    const button = await screen.findByRole("button", {
      name: "Désarchiver Gemology",
    });
    fireEvent.click(button);

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(actions.unarchive).toHaveBeenCalledWith({ id: "c-gem" });
  });

  it("nom pris par un client actif : le message seulement, aucun bouton Désarchiver", async () => {
    setup(create, {
      create: vi.fn(async () => ({
        ok: false as const,
        code: "client_name_taken" as const,
        archived: false,
      })),
    });

    fireEvent.change(screen.getByLabelText("Nom"), {
      target: { value: "Alpha" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Créer" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      messages.clients.errors.client_name_taken,
    );
    expect(screen.queryByRole("button", { name: /Désarchiver/ })).toBeNull();
  });

  it("une panne affiche « Pas enregistré » et garde la saisie", async () => {
    setup(create, {
      create: vi.fn(async () => {
        throw new Error("panne");
      }),
    });

    fireEvent.change(screen.getByLabelText("Nom"), {
      target: { value: "Ouate" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Créer" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      messages.clients.sheet.notSaved,
    );
    expect((screen.getByLabelText("Nom") as HTMLInputElement).value).toBe(
      "Ouate",
    );
  });

  it("modifier : n'envoie que ce qui change, le parent par son nom ou null", async () => {
    const { actions, onDone } = setup({
      mode: "edit",
      space: NEXXIA,
      client: BRAND,
    });

    fireEvent.change(screen.getByLabelText("Client parent"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(actions.update).toHaveBeenCalledWith({
      id: "c-brand",
      parent: null,
    });
  });

  it("Archiver appelle l'archivage avec l'identifiant et prévient quand des marques suivent", async () => {
    const { actions, onDone } = setup({
      mode: "edit",
      space: NEXXIA,
      client: HELO,
    });

    expect(
      screen.getByText("Archiver ce client archive aussi sa marque."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Archiver" }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(actions.archive).toHaveBeenCalledWith({ id: "c-helo" });
  });
});
