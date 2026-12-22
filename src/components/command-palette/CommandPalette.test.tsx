// Syntaxe `@client` / `#catégorie` dans la palette (spec todo-pro, « Palette » et « Syntaxe de saisie »).
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CurrentScope } from "@/lib/context-filter";
import { TASK_TITLE_MAX } from "@/modules/tasks/sides";

import messages from "../../../messages/fr.json";

const runAction = vi.hoisted(() => vi.fn());
const runAppAction = vi.hoisted(() => vi.fn());
const createClient = vi.hoisted(() => vi.fn());
const saveCategory = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/dashboard",
}));
vi.mock("@/app/(app)/actions", () => ({ runAction }));
vi.mock("@/app/(app)/tasks/actions", () => ({ runAppAction }));
vi.mock("@/app/(app)/settings/clients/actions", () => ({ createClient }));
vi.mock("@/app/(app)/settings/categories/actions", () => ({ saveCategory }));

import { OpenQuickAddContext } from "@/components/quick-add/quick-add-context";

import { CommandPaletteProvider } from "./CommandPaletteProvider";
import type { PaletteScope } from "./commands";

const NEXXIA = { id: "s1", name: "Nexxia", color: "indigo" as const };
const TRUSTUP = { id: "s2", name: "Trustup", color: "warm" as const };

const PRO: PaletteScope = {
  side: "pro",
  contexts: [NEXXIA, TRUSTUP],
  contextId: null,
  proContexts: [NEXXIA, TRUSTUP],
};
const PRIVATE: PaletteScope & CurrentScope = {
  side: "private",
  contexts: [],
  contextId: null,
  proContexts: [NEXXIA, TRUSTUP],
};

const client = (id: string, name: string) => ({
  id,
  name,
  contextId: NEXXIA.id,
  context: "Nexxia",
  parentId: null,
  parentName: null,
});
const CLIENTS = [client("c1", "Origine"), client("c2", "Gemology")];
const CATEGORIES = [
  { id: "k1", name: "Modifs site", contextId: NEXXIA.id, context: "Nexxia" },
  { id: "k2", name: "SEO", contextId: NEXXIA.id, context: "Nexxia" },
];

beforeEach(() => {
  vi.clearAllMocks();
  runAction.mockResolvedValue({ ok: true, result: { id: "t1" } });
  runAppAction.mockImplementation(async (name: string) => {
    if (name === "clients.list") return { ok: true, result: CLIENTS };
    if (name === "clients.listRecent") return { ok: true, result: [] };
    if (name === "tasks.listCategories")
      return { ok: true, result: CATEGORIES };
    return { ok: false };
  });
});

async function openPalette(scope: PaletteScope = PRO) {
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <OpenQuickAddContext value={vi.fn()}>
        <CommandPaletteProvider scope={scope}>{null}</CommandPaletteProvider>
      </OpenQuickAddContext>
    </NextIntlClientProvider>,
  );
  fireEvent.keyDown(window, { key: "k", metaKey: true });
  await screen.findByRole("combobox");
}

const field = () => screen.getByRole("combobox") as HTMLInputElement;
const type = (value: string) =>
  fireEvent.change(field(), { target: { value } });
const press = (key: string) => fireEvent.keyDown(field(), { key });
const option = (name: string) => screen.findByRole("option", { name });
const optionNames = () =>
  screen.queryAllByRole("option").map((o) => o.textContent);
const highlighted = () =>
  screen
    .queryAllByRole("option")
    .filter((o) => o.hasAttribute("data-highlighted"))
    .map((o) => o.textContent);
const removeClient = (name: string) =>
  screen.queryByRole("button", { name: `Retirer le client ${name}` });

describe("palette : syntaxe @client et #catégorie", () => {
  it("« @origine #modifs Changer le bandeau » : élément avec Origine · Modifs site, créé avec eux", async () => {
    await openPalette();

    type("@origine");
    await option("Client · Origine");
    type("@origine ");
    await waitFor(() => expect(field().value).toBe(""));

    type("#modifs");
    fireEvent.click(await option("Catégorie · Modifs site"));
    type("Changer le bandeau");

    await option(
      "Ajouter la tâche « Changer le bandeau » · Origine · Modifs site",
    );
    press("Enter");

    await waitFor(() =>
      expect(runAction).toHaveBeenCalledWith("tasks.create", {
        title: "Changer le bandeau",
        side: "pro",
        client: "Origine",
        category: "Modifs site",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("légende sur une seconde ligne : le titre de la tâche à ajouter reste lisible", async () => {
    await openPalette();
    type("@gem Relancer");
    field().setSelectionRange(4, 4);
    fireEvent.select(field());
    fireEvent.click(await option("Client · Gemology"));

    const row = await option("Ajouter la tâche « Relancer » · Gemology");
    const title = within(row).getByText("Ajouter la tâche « Relancer »");

    expect(title.classList.contains("line-clamp-2")).toBe(true);
    expect(title.parentElement!.classList.contains("flex-col")).toBe(true);
    expect(within(row).getByText("· Gemology").parentElement).toBe(
      title.parentElement,
    );
  });

  it("choisir une ligne client ne ferme pas la palette et passe la tâche côté Pro", async () => {
    await openPalette(PRIVATE);

    type("@gem Relancer");
    field().setSelectionRange(4, 4);
    fireEvent.select(field());
    fireEvent.click(await option("Client · Gemology"));

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(field().value).toBe("Relancer");
    expect(removeClient("Gemology")).not.toBeNull();
    // Puce posée : marge avec la bordure de la rangée de recherche.
    expect(
      screen
        .getByTestId("palette-search")
        .classList.contains("has-[button]:py-1"),
    ).toBe(true);
    expect(screen.getByTestId("palette-notice").textContent).toBe(
      "Tâche côté Pro · Nexxia",
    );
    expect(runAction).not.toHaveBeenCalled();
    await option("Ajouter la tâche « Relancer » · Gemology");
  });

  it("Entrée choisit la ligne en surbrillance, Retour arrière en tête de champ retire la puce", async () => {
    await openPalette();

    type("@gem");
    await option("Client · Gemology");
    await waitFor(() => expect(highlighted()).toEqual(["Client · Gemology"]));
    press("Enter");

    await waitFor(() => expect(removeClient("Gemology")).not.toBeNull());
    expect(field().value).toBe("");

    field().setSelectionRange(0, 0);
    press("Backspace");
    expect(removeClient("Gemology")).toBeNull();
  });

  it("jeton sans correspondance : « Créer » jamais en surbrillance, pas de tâche, Échap garde le texte", async () => {
    await openPalette();

    type("@gemolgy");
    await option("Créer le client « Gemolgy »");
    await waitFor(() =>
      expect(highlighted()).toEqual(["Ajouter la tâche « @gemolgy »"]),
    );
    expect(screen.getByTestId("palette-syntax-status").textContent).toBe(
      "Aucun client « gemolgy »",
    );
    press("Enter");

    expect(screen.getByTestId("palette-syntax-message").textContent).toBe(
      "Choisis un client, ou garde « @gemolgy » comme texte.",
    );
    expect(runAction).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();

    press("Escape");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(field().value).toBe("@gemolgy");
    expect(screen.getByTestId("disarmed-token").textContent).toBe("@gemolgy");

    press("Enter");
    await waitFor(() =>
      expect(runAction).toHaveBeenCalledWith("tasks.create", {
        title: "@gemolgy",
        side: "pro",
      }),
    );
  });

  it("jeton non résolu : le bouton du message désarme comme Échap, le focus reste au champ", async () => {
    await openPalette();
    type("@gemolgy");
    await option("Créer le client « Gemolgy »");
    await waitFor(() =>
      expect(highlighted()).toEqual(["Ajouter la tâche « @gemolgy »"]),
    );
    press("Enter");
    const keep = screen.getByRole("button", {
      name: "Garder « @gemolgy » comme texte",
    });

    expect(fireEvent.mouseDown(keep)).toBe(false);
    fireEvent.click(keep);

    expect(screen.queryByTestId("palette-syntax-message")).toBeNull();
    expect(screen.getByTestId("disarmed-token").textContent).toBe("@gemolgy");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect(runAction).not.toHaveBeenCalled();
  });

  it("Échap depuis le bouton du message désarme sans fermer la palette, focus au champ", async () => {
    await openPalette();
    type("@gemolgy");
    await option("Créer le client « Gemolgy »");
    await waitFor(() =>
      expect(highlighted()).toEqual(["Ajouter la tâche « @gemolgy »"]),
    );
    press("Enter");
    const keep = screen.getByRole("button", {
      name: "Garder « @gemolgy » comme texte",
    });
    keep.focus();

    fireEvent.keyDown(keep, { key: "Escape" });

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByTestId("disarmed-token").textContent).toBe("@gemolgy");
    expect(document.activeElement).toBe(field());
  });

  it("création en cours : bouton désactivé, Échap ne désarme ni ne ferme la palette", async () => {
    const pending = Promise.withResolvers<unknown>();
    createClient.mockReturnValue(pending.promise);
    await openPalette();
    type("@lumen");
    await option("Créer le client « Lumen »");
    await waitFor(() =>
      expect(highlighted()).toEqual(["Ajouter la tâche « @lumen »"]),
    );
    press("Enter");
    fireEvent.click(await option("Créer le client « Lumen »"));
    fireEvent.click(
      within(screen.getByTestId("quick-syntax-step")).getByRole("button", {
        name: "Créer",
      }),
    );

    press("Escape");

    expect(
      screen
        .getByRole("button", { name: "Garder « @lumen » comme texte" })
        .hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByTestId("quick-syntax-step")).toBeTruthy();
    expect(screen.queryByTestId("disarmed-token")).toBeNull();
    await act(async () => pending.resolve({ ok: false }));
  });

  it("sans clavier physique, la ligne « Garder … comme texte » désarme le jeton", async () => {
    await openPalette();

    type("@gemolgy");
    fireEvent.click(await option("Garder « @gemolgy » comme texte"));

    expect(screen.getByTestId("disarmed-token").textContent).toBe("@gemolgy");
    expect(optionNames()).toContain("Ajouter la tâche « @gemolgy »");
    expect(screen.queryByTestId("palette-syntax-status")).toBeNull();
  });

  it("créer le client depuis la palette : étape, puis puce, sans fermer ni créer de tâche", async () => {
    createClient.mockResolvedValue({
      ok: true,
      result: { id: "c9", name: "Lumen", contextId: NEXXIA.id },
    });
    await openPalette();

    type("@lumen");
    fireEvent.click(await option("Créer le client « Lumen »"));

    const step = screen.getByTestId("quick-syntax-step");
    expect(optionNames()).toEqual([]);
    expect(screen.queryByText(/Trop long/)).toBeNull();
    fireEvent.click(within(step).getByRole("button", { name: "Créer" }));

    await waitFor(() => expect(removeClient("Lumen")).not.toBeNull());
    expect(createClient).toHaveBeenCalledWith({
      name: "Lumen",
      context: "Nexxia",
    });
    expect(field().value).toBe("");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(runAction).not.toHaveBeenCalled();
  });

  it("Échap ferme d'abord l'étape de création, pas la palette", async () => {
    await openPalette();

    type("@lumen");
    fireEvent.click(await option("Créer le client « Lumen »"));
    press("Escape");

    expect(screen.queryByTestId("quick-syntax-step")).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(field().value).toBe("@lumen");
  });

  it("« @gem », Entrée, Entrée → palette ouverte, puce gardée, invite à saisir le titre", async () => {
    await openPalette();

    type("@gem");
    await waitFor(() => expect(highlighted()).toEqual(["Client · Gemology"]));
    press("Enter");
    await waitFor(() => expect(removeClient("Gemology")).not.toBeNull());

    expect(screen.getByText("Saisis le titre de la tâche")).toBeTruthy();
    expect(optionNames()).toEqual([]);
    press("Enter");

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(removeClient("Gemology")).not.toBeNull();
    expect(runAction).not.toHaveBeenCalled();
  });

  it("titre trop long : « Créer » n'est pas en surbrillance, « Garder » passe devant", async () => {
    await openPalette();
    const value = `${"a".repeat(TASK_TITLE_MAX)} @gemolgy`;

    type(value);
    await option("Créer le client « Gemolgy »");

    await waitFor(() =>
      expect(highlighted()).toEqual(["Garder « @gemolgy » comme texte"]),
    );
    expect(optionNames()).toEqual([
      "Garder « @gemolgy » comme texte",
      "Créer le client « Gemolgy »",
    ]);
  });

  it("Échap depuis un bouton de l'étape de création ferme l'étape, pas la palette", async () => {
    await openPalette();

    type("@lumen");
    fireEvent.click(await option("Créer le client « Lumen »"));
    const button = within(screen.getByTestId("quick-syntax-step")).getByRole(
      "button",
      { name: "Trustup" },
    );
    button.focus();
    fireEvent.keyDown(button, { key: "Escape" });

    expect(screen.queryByTestId("quick-syntax-step")).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(field().value).toBe("@lumen");
    expect(document.activeElement).toBe(field());
  });

  it("« @gemology Relancer » saisi d'un bloc : élément « Relancer » · Gemology, créé avec le client", async () => {
    await openPalette();

    type("@gemology Relancer");
    fireEvent.click(await option("Ajouter la tâche « Relancer » · Gemology"));

    await waitFor(() =>
      expect(runAction).toHaveBeenCalledWith("tasks.create", {
        title: "Relancer",
        side: "pro",
        client: "Gemology",
      }),
    );
  });
});
