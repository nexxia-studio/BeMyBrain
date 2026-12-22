import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getUserTimeZone } from "@/modules/core/time-zone";

import en from "../../../messages/en.json";
import messages from "../../../messages/fr.json";
import type { QuickAddScope } from "../quick-add/quick-add-types";

const runAppAction = vi.hoisted(() => vi.fn());
vi.mock("@/app/(app)/tasks/actions", () => ({ runAppAction }));
const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/app/(app)/settings/clients/actions", () => ({ createClient }));
const saveCategory = vi.hoisted(() => vi.fn());
vi.mock("@/app/(app)/settings/categories/actions", () => ({ saveCategory }));

import { TaskQuickAddForm } from "./TaskQuickAddForm";

const TRUSTUP = {
  id: "6f1c2b9e-3a4d-4e5f-8a7b-1c2d3e4f5a6b",
  name: "Trustup",
  color: "warm",
} as const;
const NEXXIA = {
  id: "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d",
  name: "Nexxia",
  color: "indigo",
} as const;
const TASK_ID = "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

const PRO_TRUSTUP: QuickAddScope = {
  side: "pro",
  contexts: [TRUSTUP, NEXXIA],
  contextId: TRUSTUP.id,
};

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function renderForm(scope: QuickAddScope = PRO_TRUSTUP, onClose = vi.fn()) {
  const initialFocusRef = createRef<HTMLInputElement>();
  render(
    <NextIntlClientProvider
      locale="fr"
      messages={messages}
      timeZone={getUserTimeZone()}
    >
      <TaskQuickAddForm
        scope={scope}
        initialFocusRef={initialFocusRef}
        onClose={onClose}
      />
    </NextIntlClientProvider>,
  );
  return { initialFocusRef, onClose };
}

const title = () => screen.getByRole("combobox", { name: "Tâche" });
const submit = () => screen.getByRole("button", { name: /^Ajout/ });
const contextChip = () => screen.getByRole("button", { name: /^Espace :/ });
const dateChip = () => screen.getByRole("button", { name: /^Date :/ });
const tagsChip = () => screen.getByRole("button", { name: /^Tags :/ });

/** Entrée dans le titre : envoi du formulaire. */
const form = () => title().closest("form") as HTMLFormElement;

function typeTitle(value: string) {
  fireEvent.change(title(), { target: { value } });
}

/** Paramètres du dernier appel à `tasks.create`. */
function createParams(): Record<string, unknown> {
  const call = runAppAction.mock.calls.findLast(
    ([name]) => name === "tasks.create",
  );
  return call?.[1] as Record<string, unknown>;
}

async function openTags() {
  fireEvent.click(tagsChip());
  return screen.findByRole("textbox", { name: "Chercher ou créer un tag" });
}

beforeEach(() => {
  vi.clearAllMocks();
  // Jeudi 19 novembre 2026, 11:00 à Bruxelles.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
  runAppAction.mockImplementation(async (name: string) =>
    name === "tasks.listTags"
      ? { ok: true, result: [{ id: "t1", name: "client" }] }
      : { ok: true, result: { id: TASK_ID } },
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ajout rapide : formulaire tâche", () => {
  it("pastilles vides : elles nomment leur champ (Espace, Date, Tags), rien d'autre ne le fait", () => {
    renderForm({ side: "pro", contexts: [TRUSTUP, NEXXIA], contextId: null });

    expect(contextChip().textContent).toBe("Espace");
    expect(dateChip().textContent).toBe("Date");
    expect(tagsChip().textContent).toBe("Tags");
  });

  it("nom accessible de chaque pastille vide : commence par le texte visible (WCAG 2.5.3, commande vocale)", () => {
    renderForm({ side: "pro", contexts: [TRUSTUP, NEXXIA], contextId: null });

    for (const chip of [contextChip(), dateChip(), tagsChip()]) {
      expect(chip.getAttribute("aria-label")).toMatch(
        new RegExp(`^${chip.textContent} :`),
      );
    }
    expect(dateChip().getAttribute("aria-label")).toBe("Date : Sans date");
  });

  it("titre seul → création avec le côté et l'espace courants, sans date ni tags", async () => {
    renderForm();

    typeTitle("Relancer le devis");
    fireEvent.click(submit());

    await waitFor(() =>
      expect(createParams()).toEqual({
        title: "Relancer le devis",
        side: "pro",
        context: "Trustup",
      }),
    );
  });

  it("aucun espace filtré : création sur le côté actif, sans espace", async () => {
    renderForm({ side: "private", contexts: [], contextId: null });

    typeTitle("Acheter des ampoules");
    fireEvent.submit(form());

    await waitFor(() =>
      expect(createParams()).toEqual({
        title: "Acheter des ampoules",
        side: "private",
      }),
    );
  });

  it("sans espace sur le côté : pas de pastille Espace", () => {
    renderForm({ side: "private", contexts: [], contextId: null });

    expect(screen.queryByRole("button", { name: /^Espace :/ })).toBeNull();
  });

  it("espace, date et tag choisis chacun en un tap", async () => {
    renderForm();
    typeTitle("Relancer le devis");

    fireEvent.click(contextChip());
    fireEvent.click(
      await screen.findByRole("menuitemradio", { name: "Nexxia" }),
    );
    fireEvent.click(dateChip());
    fireEvent.click(await screen.findByRole("button", { name: /^Demain/ }));
    await openTags();
    fireEvent.click(await screen.findByRole("button", { name: "client" }));
    fireEvent.click(submit());

    await waitFor(() =>
      expect(createParams()).toEqual({
        title: "Relancer le devis",
        side: "pro",
        context: "Nexxia",
        dueDate: "2026-11-20",
        tags: ["client"],
      }),
    );
  });

  it("raccourcis de date : ce week-end = samedi qui suit, semaine prochaine = lundi", async () => {
    renderForm();
    typeTitle("Tondre");

    fireEvent.click(dateChip());
    fireEvent.click(
      await screen.findByRole("button", { name: /^Ce week-end/ }),
    );

    expect(dateChip().textContent).toContain("Ce week-end");
    fireEvent.click(dateChip());
    fireEvent.click(
      await screen.findByRole("button", { name: /^Semaine prochaine/ }),
    );
    fireEvent.click(submit());
    await waitFor(() =>
      expect(createParams()).toMatchObject({ dueDate: "2026-11-23" }),
    );
  });

  it("Choisir… une date puis ajouter une heure", async () => {
    renderForm();
    typeTitle("Dentiste");

    fireEvent.click(dateChip());
    fireEvent.change(await screen.findByLabelText("Choisir…"), {
      target: { value: "2026-12-03" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter une heure" }));
    fireEvent.change(screen.getByLabelText("Heure"), {
      target: { value: "14:30" },
    });
    fireEvent.click(submit());

    await waitFor(() =>
      expect(createParams()).toMatchObject({
        dueDate: "2026-12-03",
        dueTime: "14:30",
      }),
    );
  });

  it("tag inconnu tapé → « Créer « … » » l'ajoute", async () => {
    renderForm();
    typeTitle("Relancer le devis");

    const search = await openTags();
    fireEvent.change(search, { target: { value: "Devis 2027" } });
    fireEvent.click(
      await screen.findByRole("button", { name: "Créer « Devis 2027 »" }),
    );
    fireEvent.click(submit());

    await waitFor(() =>
      expect(createParams()).toMatchObject({ tags: ["Devis 2027"] }),
    );
  });

  it("tag existant tapé dans une autre casse : pas de création, le tag existant est proposé", async () => {
    renderForm();

    const search = await openTags();
    fireEvent.change(search, { target: { value: "CLIENT" } });

    expect(await screen.findByRole("button", { name: "client" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Créer/ })).toBeNull();
  });

  it("tags non chargés : message, création toujours possible", async () => {
    runAppAction.mockImplementation(async (name: string) =>
      name === "tasks.listTags" ? { ok: false } : { ok: true, result: {} },
    );
    renderForm();

    const search = await openTags();
    fireEvent.change(search, { target: { value: "client" } });

    expect(
      await screen.findByText("Tags non chargés. Tu peux en créer."),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Créer « client »" }),
    ).toBeTruthy();
  });

  it("succès : titre, date et tags vidés, espace gardé, focus au titre, message avec lien Ouvrir", async () => {
    const { initialFocusRef } = renderForm();
    typeTitle("Relancer le devis");
    fireEvent.click(dateChip());
    fireEvent.click(await screen.findByRole("button", { name: /^Demain/ }));
    const search = await openTags();
    fireEvent.change(search, { target: { value: "devis" } });
    fireEvent.click(
      await screen.findByRole("button", { name: "Créer « devis »" }),
    );
    fireEvent.keyDown(search, { key: "Escape" });

    fireEvent.click(submit());

    const status = await screen.findByTestId("quick-add-status");
    await waitFor(() => expect(status.textContent).toContain("Tâche ajoutée"));
    expect(
      within(status).getByRole("link", { name: "Ouvrir" }).getAttribute("href"),
    ).toBe(`/tasks/${TASK_ID}`);
    expect((title() as HTMLInputElement).value).toBe("");
    expect(dateChip().getAttribute("aria-label")).toBe("Date : Sans date");
    expect(tagsChip().getAttribute("aria-label")).toBe("Tags : Aucun");
    expect(contextChip().getAttribute("aria-label")).toBe("Espace : Trustup");
    expect(document.activeElement).toBe(title());
    expect(initialFocusRef.current).toBe(title());
  });

  it("après un succès, les tags sont relus : un tag créé à l'ajout précédent n'est plus proposé en Créer", async () => {
    const known = [{ id: "t1", name: "client" }];
    runAppAction.mockImplementation(
      async (name: string, params: { tags?: string[] }) => {
        if (name === "tasks.listTags") return { ok: true, result: [...known] };
        for (const tag of params.tags ?? [])
          known.push({ id: `t${known.length + 1}`, name: tag });
        return { ok: true, result: { id: TASK_ID } };
      },
    );
    renderForm();
    typeTitle("Relancer le devis");
    let search = await openTags();
    fireEvent.change(search, { target: { value: "devis" } });
    fireEvent.click(
      await screen.findByRole("button", { name: "Créer « devis »" }),
    );
    fireEvent.keyDown(search, { key: "Escape" });
    fireEvent.click(submit());
    await screen.findByRole("link", { name: "Ouvrir" });
    // Le message de succès peut s'afficher un rendu avant la fin de la transition : pastilles encore
    // désactivées, un clic serait ignoré (vu sous la charge de la suite complète). On attend, comme l'utilisateur.
    await waitFor(() =>
      expect((tagsChip() as HTMLButtonElement).disabled).toBe(false),
    );

    search = await openTags();
    fireEvent.change(search, { target: { value: "devis" } });

    expect(await screen.findByRole("button", { name: "devis" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Créer/ })).toBeNull();
  });

  it("lien Ouvrir : ferme l'ajout rapide", async () => {
    const { onClose } = renderForm();
    typeTitle("Relancer le devis");
    fireEvent.click(submit());

    fireEvent.click(await screen.findByRole("link", { name: "Ouvrir" }));

    expect(onClose).toHaveBeenCalled();
  });

  it("refus traduit : saisie conservée, message du code", async () => {
    runAppAction.mockResolvedValue({ ok: false, code: "context_not_found" });
    renderForm();
    typeTitle("Relancer le devis");

    fireEvent.click(submit());

    const status = await screen.findByTestId("quick-add-status");
    await waitFor(() => expect(status.textContent).toBe("Espace introuvable."));
    expect((title() as HTMLInputElement).value).toBe("Relancer le devis");
  });

  it("panne (appel rejeté) : saisie conservée, message générique", async () => {
    runAppAction.mockRejectedValue(new Error("réseau"));
    renderForm();
    typeTitle("Relancer le devis");

    fireEvent.click(submit());

    const status = await screen.findByTestId("quick-add-status");
    await waitFor(() =>
      expect(status.textContent).toBe("Tâche non ajoutée. Réessaie."),
    );
    expect((title() as HTMLInputElement).value).toBe("Relancer le devis");
  });

  it("bouton désactivé tant que le titre est vide ou blanc", () => {
    renderForm();

    expect((submit() as HTMLButtonElement).disabled).toBe(true);
    typeTitle("   ");
    expect((submit() as HTMLButtonElement).disabled).toBe(true);
    typeTitle("Relancer");
    expect((submit() as HTMLButtonElement).disabled).toBe(false);
  });

  it("bouton désactivé pendant l'appel, un seul envoi", async () => {
    const pending = deferred<unknown>();
    runAppAction.mockReturnValue(pending.promise);
    renderForm();
    typeTitle("Relancer le devis");

    fireEvent.click(submit());
    await waitFor(() =>
      expect((submit() as HTMLButtonElement).disabled).toBe(true),
    );
    fireEvent.submit(form());

    // Les autres appels sont les lectures des récents (côté Pro).
    expect(
      runAppAction.mock.calls.filter(([name]) => name === "tasks.create"),
    ).toHaveLength(1);
    expect(submit().textContent).toBe("Ajout…");
    await act(async () =>
      pending.resolve({ ok: true, result: { id: TASK_ID } }),
    );
    await waitFor(() => expect((title() as HTMLInputElement).value).toBe(""));
  });
});

// Pastilles Client et Catégorie (spec todo-pro, « Ajout rapide »).
describe("ajout rapide : client et catégorie", () => {
  const GEMOLOGY = {
    id: "c1",
    name: "Gemology",
    contextId: NEXXIA.id,
    context: "Nexxia",
    parentId: null,
    parentName: null,
    archived: false,
    brandCount: 0,
  };
  const CLIENTS = [
    GEMOLOGY,
    {
      ...GEMOLOGY,
      id: "c2",
      name: "Ouate",
      contextId: TRUSTUP.id,
      context: "Trustup",
    },
  ];
  const SEO_TRUSTUP = {
    id: "k1",
    name: "Référencement",
    contextId: TRUSTUP.id,
    context: "Trustup",
    position: 0,
    archived: false,
  };
  const SEO_NEXXIA = {
    id: "k2",
    name: "SEO",
    contextId: NEXXIA.id,
    context: "Nexxia",
    position: 0,
    archived: false,
  };
  const PRIVATE_SCOPE: QuickAddScope = {
    side: "private",
    contexts: [],
    contextId: null,
    proContexts: [TRUSTUP, NEXXIA],
  };

  beforeEach(() => {
    runAppAction.mockImplementation(async (name: string) => {
      if (name === "clients.list") return { ok: true, result: CLIENTS };
      if (name === "clients.listRecent")
        return { ok: true, result: [CLIENTS[1]] };
      if (name === "tasks.listCategories")
        return { ok: true, result: [SEO_TRUSTUP, SEO_NEXXIA] };
      if (name === "tasks.listTags") return { ok: true, result: [] };
      return { ok: true, result: { id: TASK_ID } };
    });
  });

  const clientChip = () => screen.getByRole("button", { name: /^Client :/ });
  const categoryChip = () =>
    screen.getByRole("button", { name: /^Catégorie :/ });

  async function chooseClient(name: string) {
    fireEvent.click(clientChip());
    const popupEl = (await screen.findByRole("searchbox")).closest(
      "[role='dialog']",
    ) as HTMLElement;
    fireEvent.click(await within(popupEl).findByRole("button", { name }));
  }

  it("ordre des pastilles : Espace, Client, Catégorie, Date, Tags", () => {
    renderForm(PRIVATE_SCOPE);
    const names = screen
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label") ?? "")
      .filter((n) => /^(Espace|Client|Catégorie|Date|Tags) :/.test(n))
      .map((n) => n.split(" :")[0]);
    // Sans espace sur le côté Privé, la pastille Espace est absente.
    expect(names).toEqual(["Client", "Catégorie", "Date", "Tags"]);
    expect(clientChip().textContent).toBe("Client");
    expect(categoryChip().textContent).toBe("Catégorie");
  });

  it("choisir Gemology côté Privé → Pro, Nexxia, message, création côté Pro", async () => {
    renderForm(PRIVATE_SCOPE);

    await chooseClient("Gemology");

    expect(clientChip().textContent).toBe("Gemology");
    expect(screen.getByTestId("quick-add-notice").textContent).toBe(
      "Tâche côté Pro · Nexxia",
    );
    expect(contextChip().textContent).toBe("Nexxia");

    typeTitle("Corriger les balises");
    fireEvent.click(submit());
    await waitFor(() =>
      expect(createParams()).toEqual({
        title: "Corriger les balises",
        side: "pro",
        client: "Gemology",
      }),
    );
  });

  it("côté Privé avec un espace privé filtré : une catégorie Pro passe la tâche en Pro dans son espace", async () => {
    const HOME = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Maison",
      color: "warm",
    } as const;
    renderForm({
      side: "private",
      contexts: [HOME],
      contextId: HOME.id,
      proContexts: [TRUSTUP, NEXXIA],
    });

    fireEvent.click(categoryChip());
    fireEvent.click(await screen.findByRole("button", { name: /^SEO/ }));

    expect(screen.getByTestId("quick-add-notice").textContent).toBe(
      "Tâche côté Pro · Nexxia",
    );
    expect(contextChip().textContent).toBe("Nexxia");
  });

  it("catégorie Trustup puis client Nexxia → catégorie retirée, message", async () => {
    renderForm({
      ...PRO_TRUSTUP,
      contextId: null,
      proContexts: [TRUSTUP, NEXXIA],
    });

    fireEvent.click(categoryChip());
    fireEvent.click(
      await screen.findByRole("button", { name: /^Référencement/ }),
    );
    expect(categoryChip().textContent).toBe("Référencement");

    await chooseClient("Gemology");

    expect(categoryChip().textContent).toBe("Catégorie");
    expect(screen.getByTestId("quick-add-notice").textContent).toContain(
      "Catégorie retirée : elle appartient à Trustup",
    );
  });

  it("Créer n'est pas l'option active à l'ouverture, ni quand rien ne correspond", async () => {
    renderForm(PRIVATE_SCOPE);
    fireEvent.click(clientChip());
    const search = await screen.findByRole("searchbox");

    fireEvent.change(search, { target: { value: "Gemolgy" } });

    const create = await screen.findByRole("button", {
      name: /^Créer le client « Gemolgy » dans/,
    });
    expect(create.hasAttribute("data-highlighted")).toBe(false);
    expect(screen.getByText("Aucun client « Gemolgy »")).toBeTruthy();
    for (const button of screen.getAllByRole("button")) {
      expect(button.hasAttribute("data-highlighted")).toBe(false);
    }
  });

  it("recherche sans accent ni casse, Entrée choisit la première ligne", async () => {
    renderForm(PRIVATE_SCOPE);
    fireEvent.click(clientChip());
    const search = await screen.findByRole("searchbox");
    await screen.findByRole("button", { name: "Aucun" });

    fireEvent.change(search, { target: { value: "GÉMO" } });
    fireEvent.keyDown(search, { key: "Enter" });

    await waitFor(() => expect(clientChip().textContent).toBe("Gemology"));
  });

  it("« Créer le client » appelle createClient de Réglages et choisit le client créé", async () => {
    createClient.mockResolvedValue({
      ok: true,
      result: {
        id: "c9",
        name: "Gemolgy",
        contextId: NEXXIA.id,
        parentId: null,
        archived: false,
      },
    });
    renderForm(PRIVATE_SCOPE);
    fireEvent.click(clientChip());
    const search = await screen.findByRole("searchbox");
    fireEvent.change(search, { target: { value: "Gemolgy" } });

    fireEvent.click(
      await screen.findByRole("button", {
        name: /^Créer le client « Gemolgy »/,
      }),
    );

    await waitFor(() => expect(clientChip().textContent).toBe("Gemolgy"));
    expect(createClient).toHaveBeenCalledWith({
      name: "Gemolgy",
      context: "Nexxia",
    });
    expect(runAppAction).not.toHaveBeenCalledWith(
      "clients.create",
      expect.anything(),
    );
  });

  it("« Créer la catégorie » appelle saveCategory dans l'espace fixé", async () => {
    saveCategory.mockResolvedValue({
      ok: true,
      result: {
        id: "k9",
        name: "Blog",
        contextId: TRUSTUP.id,
        position: 1,
        archived: false,
      },
    });
    renderForm();
    fireEvent.click(categoryChip());
    const search = await screen.findByRole("searchbox");
    fireEvent.change(search, { target: { value: "Blog" } });

    fireEvent.click(
      await screen.findByRole("button", {
        name: /^Créer la catégorie « Blog » dans Trustup/,
      }),
    );

    await waitFor(() => expect(categoryChip().textContent).toBe("Blog"));
    expect(saveCategory).toHaveBeenCalledWith({
      name: "Blog",
      context: "Trustup",
    });
  });

  it("après ajout : client et espace gardés, catégorie vidée", async () => {
    renderForm(PRIVATE_SCOPE);
    await chooseClient("Gemology");
    fireEvent.click(categoryChip());
    fireEvent.click(await screen.findByRole("button", { name: /^SEO/ }));
    expect(categoryChip().textContent).toBe("SEO");

    typeTitle("Corriger les balises");
    fireEvent.click(submit());
    await waitFor(() =>
      expect(createParams()).toMatchObject({
        client: "Gemology",
        category: "SEO",
      }),
    );
    await screen.findByText("Tâche ajoutée");

    expect(clientChip().textContent).toBe("Gemology");
    expect(contextChip().textContent).toBe("Nexxia");
    expect(categoryChip().textContent).toBe("Catégorie");
  });

  it("changer d'espace à la main retire un client d'un autre espace, avec message", async () => {
    renderForm({ ...PRO_TRUSTUP, proContexts: [TRUSTUP, NEXXIA] });
    await chooseClient("Gemology");
    expect(contextChip().textContent).toBe("Nexxia");

    fireEvent.click(contextChip());
    fireEvent.click(
      await screen.findByRole("menuitemradio", { name: "Trustup" }),
    );

    expect(clientChip().textContent).toBe("Client");
    expect(screen.getByTestId("quick-add-notice").textContent).toContain(
      "Client retiré : il appartient à Nexxia",
    );
  });
});

// Syntaxe `@client` et `#catégorie` (spec todo-pro, « Syntaxe de saisie »).
describe("ajout rapide : puces des derniers clients", () => {
  const client = (id: string, name: string, contextId: string) => ({
    id,
    name,
    contextId,
    context: contextId === NEXXIA.id ? "Nexxia" : "Trustup",
    parentId: null,
    parentName: null,
  });
  const GEMOLOGY = client("c1", "Gemology", NEXXIA.id);
  const OUATE = client("c2", "Ouate", TRUSTUP.id);
  let recent: ReturnType<typeof client>[];

  beforeEach(() => {
    recent = [OUATE, GEMOLOGY];
    runAppAction.mockImplementation(async (name: string) => {
      if (name === "clients.list")
        return { ok: true, result: [GEMOLOGY, OUATE] };
      if (name === "clients.listRecent") return { ok: true, result: recent };
      return { ok: true, result: { id: TASK_ID } };
    });
  });

  const row = () => screen.queryByRole("group", { name: "Récents" });
  const findRow = () => screen.findByRole("group", { name: "Récents" });
  const chip = (name: string) => within(row()!).getByRole("button", { name });
  const recentReads = () =>
    runAppAction.mock.calls.filter(([name]) => name === "clients.listRecent")
      .length;

  it("côté Pro : les récents dans l'ordre reçu", async () => {
    renderForm();

    const group = await findRow();
    expect(
      within(group)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Ouate", "Gemology"]);
  });

  it("côté Privé → rangée absente", async () => {
    renderForm({
      side: "private",
      contexts: [],
      contextId: null,
      proContexts: [TRUSTUP, NEXXIA],
    });

    await act(async () => {});

    expect(row()).toBeNull();
    expect(runAppAction).not.toHaveBeenCalled();
  });

  it("aucun client récent → rien", async () => {
    recent = [];
    renderForm();

    await waitFor(() => expect(recentReads()).toBe(1));
    await act(async () => {});

    expect(row()).toBeNull();
  });

  it("tap → client posé avec ses effets, second tap → retiré", async () => {
    renderForm();
    await findRow();

    fireEvent.click(chip("Gemology"));

    expect(chip("Gemology").getAttribute("aria-pressed")).toBe("true");
    expect(contextChip().textContent).toBe("Nexxia");
    expect(screen.getByTestId("quick-add-notice").textContent).toBe(
      "Tâche côté Pro · Nexxia",
    );
    expect(screen.getByRole("button", { name: /^Client :/ }).textContent).toBe(
      "Gemology",
    );

    fireEvent.click(chip("Gemology"));

    expect(chip("Gemology").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: /^Client :/ }).textContent).toBe(
      "Client",
    );
  });

  it("un appui ne prend pas le focus au titre (clavier iOS)", async () => {
    renderForm();
    await findRow();

    // `false` : l'action par défaut du mousedown (déplacer le focus) est annulée.
    expect(fireEvent.mouseDown(chip("Gemology"))).toBe(false);
  });

  it("menu de syntaxe, étape « Créer » ou jeton non résolu : la rangée s'efface, sans relecture", async () => {
    renderForm();
    await findRow();

    typeTitle("@zest");
    expect(row()).toBeNull();

    // Étape de création.
    fireEvent.click(
      await screen.findByRole("option", { name: "Créer le client « Zest »" }),
    );
    expect(screen.getByTestId("quick-syntax-step")).toBeTruthy();
    expect(row()).toBeNull();

    typeTitle("@zest Test");
    fireEvent.submit(screen.getByRole("combobox").closest("form")!);
    expect(screen.getByTestId("quick-syntax-message").textContent).not.toBe("");
    expect(row()).toBeNull();

    // La syntaxe lit aussi les clients : seul le retour de la rangée ne doit rien relire.
    const reads = recentReads();
    typeTitle("Test");
    expect(row()).not.toBeNull();
    await act(async () => {});
    expect(recentReads()).toBe(reads);
  });

  it("après un ajout : récents relus, client gardé", async () => {
    renderForm();
    await findRow();
    fireEvent.click(chip("Gemology"));
    recent = [GEMOLOGY, OUATE];

    typeTitle("Corriger les balises");
    fireEvent.click(submit());

    await waitFor(() => expect(recentReads()).toBe(2));
    await waitFor(() =>
      expect(
        within(row()!)
          .getAllByRole("button")
          .map((b) => b.textContent),
      ).toEqual(["Gemology", "Ouate"]),
    );
    expect(chip("Gemology").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("ajout rapide : syntaxe @ et #", () => {
  const client = (
    id: string,
    name: string,
    space: typeof NEXXIA | typeof TRUSTUP = NEXXIA,
    parent: { id: string; name: string } | null = null,
  ) => ({
    id,
    name,
    contextId: space.id,
    context: space.name,
    parentId: parent?.id ?? null,
    parentName: parent?.name ?? null,
  });
  const CLIENTS = [
    client("c1", "Gemology"),
    client("c2", "Ouate", TRUSTUP),
    client("c3", "Ouate France", TRUSTUP),
    client("c4", "HElo"),
    client("c5", "Lumen Bio", NEXXIA, { id: "c4", name: "HElo" }),
  ];
  const CATEGORIES = [
    { id: "k1", name: "SEO", contextId: TRUSTUP.id, context: "Trustup" },
    { id: "k2", name: "SEO", contextId: NEXXIA.id, context: "Nexxia" },
  ];
  const PRIVATE_SCOPE: QuickAddScope = {
    side: "private",
    contexts: [],
    contextId: null,
    proContexts: [TRUSTUP, NEXXIA],
  };

  beforeEach(() => {
    runAppAction.mockImplementation(async (name: string) => {
      if (name === "clients.list") return { ok: true, result: CLIENTS };
      if (name === "clients.listRecent") return { ok: true, result: [] };
      if (name === "tasks.listCategories")
        return { ok: true, result: CATEGORIES };
      if (name === "tasks.listTags") return { ok: true, result: [] };
      return { ok: true, result: { id: TASK_ID } };
    });
  });

  const input = () => title() as HTMLInputElement;
  const option = (name: string | RegExp) =>
    screen.findByRole("option", { name });
  const message = () =>
    screen.queryByTestId("quick-syntax-message")?.textContent ?? "";
  const notice = () => screen.getByTestId("quick-add-notice").textContent;
  const press = (key: string) => fireEvent.keyDown(input(), { key });
  /** Entrée dans le titre : le navigateur envoie le formulaire si la touche n'est pas prise. */
  function enter() {
    if (fireEvent.keyDown(input(), { key: "Enter" })) fireEvent.submit(form());
  }
  const clientToken = (name: string) =>
    screen.queryByRole("button", { name: `Retirer le client ${name}` });
  const categoryToken = (name: string) =>
    screen.queryByRole("button", { name: `Retirer la catégorie ${name}` });
  const created = () =>
    runAppAction.mock.calls.filter(([name]) => name === "tasks.create");
  /** Listes lues (déclenchées par le premier jeton). */
  async function loaded() {
    await act(async () => {});
  }

  it("« @gem », Entrée → puce Gemology, jeton retiré du titre, tâche côté Pro", async () => {
    renderForm(PRIVATE_SCOPE);
    input().focus();
    typeTitle("Corriger @gem");
    await option("Gemology");

    enter();

    expect(clientToken("Gemology")).toBeTruthy();
    expect(input().value.trim()).toBe("Corriger");
    expect(created()).toHaveLength(0);
    expect(document.activeElement).toBe(input());
    expect(notice()).toBe("Tâche côté Pro · Nexxia");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("correspondance exacte unique suivie d'une espace → puce sans passer par le menu", async () => {
    renderForm();
    typeTitle("@gemology");
    await option("Gemology");

    typeTitle("@gemology ");

    expect(clientToken("Gemology")).toBeTruthy();
    expect(input().value).toBe("");
  });

  it("« @ouate » + espace : pas de résolution, menu gardé sur Ouate, Entrée le choisit", async () => {
    renderForm();
    typeTitle("@ouate");
    await option("Ouate");

    typeTitle("@ouate ");

    expect(clientToken("Ouate")).toBeNull();
    expect(
      screen
        .getByRole("option", { name: "Ouate" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    enter();
    expect(clientToken("Ouate")).toBeTruthy();
  });

  it("parent puis marques : « HElo · 1 marque », « Lumen Bio · HElo »", async () => {
    renderForm();
    typeTitle("@helo");

    await option("HElo · 1 marque");
    expect(
      screen
        .getAllByRole("option")
        .slice(0, 2)
        .map((row) => row.textContent),
    ).toEqual(["HElo · 1 marque", "Lumen Bio · HElo"]);
  });

  it("flèches : la surbrillance descend, Entrée choisit la ligne", async () => {
    renderForm();
    typeTitle("@ouate");
    await option("Ouate France");

    press("ArrowDown");
    enter();

    expect(clientToken("Ouate France")).toBeTruthy();
  });

  it("« Créer » n'est jamais actif par défaut", async () => {
    renderForm();
    typeTitle("@gemolgy");

    const create = await option("Créer le client « Gemolgy »");

    expect(create.getAttribute("aria-selected")).toBe("false");
    expect(input().getAttribute("aria-activedescendant")).toBeNull();
    expect(screen.getByText("Aucun client « gemolgy »")).toBeTruthy();
  });

  it("en anglais, le message ne mentionne ni Échap ni le titre", () => {
    expect(en.tasks.quickAdd.syntax).toMatchObject({
      unresolvedClient: "Choose a client, or keep “{token}” as text.",
      unresolvedCategory: "Choose a category, or keep “{token}” as text.",
    });
  });

  it("« @gemolgy Test » puis Entrée → non créée, message ; Échap puis Entrée → créée avec le texte", async () => {
    renderForm();
    typeTitle("@gemolgy Test");
    await loaded();

    enter();

    expect(message()).toBe(
      "Choisis un client, ou garde « @gemolgy » comme texte.",
    );
    expect(created()).toHaveLength(0);
    await option("Créer le client « Gemolgy »");

    press("Escape");

    expect(message()).toBe("");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByTestId("disarmed-token").textContent).toBe("@gemolgy");
    enter();
    await waitFor(() =>
      expect(createParams()).toMatchObject({ title: "@gemolgy Test" }),
    );
    expect(createParams()).not.toHaveProperty("client");
  });

  it("sans clavier physique : la ligne « Garder … comme texte » désarme", async () => {
    renderForm();
    typeTitle("@gemolgy");

    fireEvent.click(await option("Garder « @gemolgy » comme texte"));

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByTestId("disarmed-token").textContent).toBe("@gemolgy");
  });

  const keepButton = (token: string) =>
    screen.queryByRole("button", { name: `Garder « ${token} » comme texte` });

  it("jeton non résolu : le bouton du message désarme comme Échap, le focus reste au titre", async () => {
    renderForm();
    input().focus();
    typeTitle("@gemolgy Test");
    await loaded();
    enter();
    const keep = keepButton("@gemolgy")!;

    // `false` : l'appui est annulé, le clavier iOS reste sur le titre.
    expect(fireEvent.mouseDown(keep)).toBe(false);
    expect(screen.queryByRole("option", { name: /^Garder/ })).toBeNull();
    fireEvent.click(keep);

    expect(message()).toBe("");
    expect(keepButton("@gemolgy")).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByTestId("disarmed-token").textContent).toBe("@gemolgy");
    expect(document.activeElement).toBe(input());
    enter();
    await waitFor(() =>
      expect(createParams()).toMatchObject({ title: "@gemolgy Test" }),
    );
  });

  it("plusieurs jetons non résolus : le bouton vise celui du message, qui passe au suivant", async () => {
    renderForm();
    typeTitle("@gemolgy #zzz Test");
    await loaded();
    enter();

    fireEvent.click(keepButton("@gemolgy")!);

    expect(message()).toBe(
      "Choisis une catégorie, ou garde « #zzz » comme texte.",
    );
    fireEvent.click(keepButton("#zzz")!);
    expect(message()).toBe("");
    enter();
    await waitFor(() =>
      expect(createParams()).toMatchObject({ title: "@gemolgy #zzz Test" }),
    );
  });

  it("menu fermé par l'étape de création : le bouton du message reste accessible", async () => {
    renderForm();
    typeTitle("@gemolgy");
    await loaded();
    enter();
    fireEvent.click(await option("Créer le client « Gemolgy »"));
    expect(screen.queryByRole("listbox")).toBeNull();

    fireEvent.click(keepButton("@gemolgy")!);

    expect(screen.queryByTestId("quick-syntax-step")).toBeNull();
    expect(screen.getByTestId("disarmed-token").textContent).toBe("@gemolgy");
  });

  it("Échap depuis le bouton du message désarme et rend le focus au titre", async () => {
    renderForm();
    typeTitle("@gemolgy");
    await loaded();
    enter();
    const keep = keepButton("@gemolgy")!;
    keep.focus();

    fireEvent.keyDown(keep, { key: "Escape" });

    expect(screen.getByTestId("disarmed-token").textContent).toBe("@gemolgy");
    expect(document.activeElement).toBe(input());
  });

  it("création en cours : bouton désactivé, Échap ignoré sans fermer le tiroir", async () => {
    const pending = Promise.withResolvers<unknown>();
    saveCategory.mockReturnValue(pending.promise);
    const outside = vi.fn();
    renderForm(PRO_TRUSTUP);
    typeTitle("#audit");
    await loaded();
    enter();
    fireEvent.click(await option("Créer la catégorie « Audit » dans Trustup"));

    document.addEventListener("keydown", outside);

    press("Escape");

    expect(keepButton("#audit")!.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByTestId("disarmed-token")).toBeNull();
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener("keydown", outside);
    await act(async () => pending.resolve({ ok: false }));
  });

  it("jeton désarmé : le reste en tapant la suite, réarmé si on le modifie", async () => {
    renderForm();
    typeTitle("@gemo");
    await option("Gemology");
    press("Escape");

    typeTitle("@gemo plus");
    expect(screen.queryByRole("listbox")).toBeNull();
    typeTitle("@gemol");

    expect(await option("Gemology")).toBeTruthy();
  });

  it("jeton désarmé : suit sa place quand un jeton placé avant devient puce", async () => {
    renderForm();
    typeTitle("@ou");
    await option("Ouate");
    press("Escape");
    // Même mot retapé devant : seul le curseur dit lequel est nouveau.
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    setValue.call(input(), "@gemology @ou");
    input().setSelectionRange(10, 10);
    fireEvent.input(input());
    await loaded();

    fireEvent.click(submit());

    await waitFor(() =>
      expect(createParams()).toMatchObject({
        title: "@ou",
        client: "Gemology",
      }),
    );
  });

  it("échec d'envoi : un jeton désarmé après un jeton résolu reste désarmé", async () => {
    let fail = true;
    const answer = runAppAction.getMockImplementation()!;
    runAppAction.mockImplementation(async (name: string) => {
      if (name === "tasks.create" && fail) return { ok: false };
      return answer(name);
    });
    renderForm();
    typeTitle("@gemology @foo");
    await loaded();
    press("Escape");
    typeTitle("@gemology @foo bar");
    expect(screen.getByTestId("disarmed-token").textContent).toBe("@foo");

    fireEvent.click(submit());
    await waitFor(() => expect(created()).toHaveLength(1));
    await act(async () => {});

    expect(input().value).toBe("@foo bar");
    expect(screen.getByTestId("disarmed-token").textContent).toBe("@foo");

    fail = false;
    fireEvent.click(submit());
    await waitFor(() => expect(created()).toHaveLength(2));
    expect(created()[1]![1]).toMatchObject({
      title: "@foo bar",
      client: "Gemology",
    });
  });

  it("message bloquant affiché : pas de seconde ligne « Aucun client », « Créer » et « Garder » restent", async () => {
    renderForm();
    typeTitle("@gemolgy Test");
    enter();

    await waitFor(() =>
      expect(message()).toBe(
        "Choisis un client, ou garde « @gemolgy » comme texte.",
      ),
    );
    expect(screen.queryByText("Aucun client « gemolgy »")).toBeNull();
    await option("Créer le client « Gemolgy »");
    expect(
      screen.getByRole("button", { name: "Garder « @gemolgy » comme texte" }),
    ).toBeTruthy();
  });

  it("une puce posée ne colle pas à la bordure du champ (marge seulement avec une puce)", async () => {
    renderForm();
    typeTitle("@gemology");
    fireEvent.click(await option("Gemology"));

    const field = clientToken("Gemology")!.parentElement!;

    expect(field.classList.contains("has-[button]:py-1")).toBe(true);
  });

  it("champ titre : combobox, liste annoncée seulement quand elle est rendue", async () => {
    renderForm();
    const attribute = (name: string) => input().getAttribute(name);
    expect(attribute("aria-autocomplete")).toBe("list");
    expect(attribute("aria-expanded")).toBe("false");
    expect(attribute("aria-controls")).toBeNull();

    typeTitle("@lumen");
    fireEvent.click(await option("Créer le client « Lumen »"));

    // Étape de création : plus de liste.
    expect(attribute("aria-expanded")).toBe("false");
    expect(attribute("aria-controls")).toBeNull();

    press("Escape");
    expect(attribute("aria-expanded")).toBe("true");
    expect(attribute("aria-controls")).toBe(
      screen.getByRole("listbox").getAttribute("id"),
    );
  });

  it("« #2 » reste du texte : pas de menu, envoi direct", async () => {
    renderForm();
    typeTitle("Ticket #2");

    expect(screen.queryByRole("listbox")).toBeNull();
    enter();

    await waitFor(() =>
      expect(createParams()).toMatchObject({ title: "Ticket #2" }),
    );
  });

  it("envoi avec « @gemology #seo » sans passer par le menu → client, catégorie de son espace, titre nettoyé", async () => {
    renderForm(PRIVATE_SCOPE);
    typeTitle("@gemology #seo Corriger les balises");
    await loaded();

    fireEvent.click(submit());

    await waitFor(() =>
      expect(createParams()).toEqual({
        title: "Corriger les balises",
        side: "pro",
        client: "Gemology",
        category: "SEO",
      }),
    );
    // Client gardé pour la rafale, catégorie vidée.
    await waitFor(() => expect(input().value).toBe(""));
    expect(clientToken("Gemology")).toBeTruthy();
    expect(categoryToken("SEO")).toBeNull();
  });

  it("catégorie sans espace fixé : l'espace accompagne le nom ; la choisir fixe l'espace", async () => {
    renderForm(PRIVATE_SCOPE);
    typeTitle("#seo");

    fireEvent.click(await option("SEO · Nexxia"));

    expect(categoryToken("SEO")).toBeTruthy();
    expect(contextChip().textContent).toBe("Nexxia");
  });

  it("puce Catégorie posée, client d'un autre espace choisi au menu → catégorie retirée, message", async () => {
    renderForm(PRO_TRUSTUP);
    typeTitle("#seo");
    fireEvent.click(await option("SEO"));
    typeTitle("@gemology");

    fireEvent.click(await option("Gemology"));

    expect(categoryToken("SEO")).toBeNull();
    expect(notice()).toContain("Catégorie retirée : elle appartient à Trustup");
  });

  it("puce Catégorie posée, client d'un autre espace résolu à l'envoi → catégorie retirée, message", async () => {
    renderForm(PRO_TRUSTUP);
    typeTitle("#seo");
    fireEvent.click(await option("SEO"));
    typeTitle("Balises @gemology");
    await loaded();

    fireEvent.click(submit());

    await waitFor(() =>
      expect(createParams()).toEqual({
        title: "Balises",
        side: "pro",
        client: "Gemology",
      }),
    );
    expect(notice()).toContain("Catégorie retirée : elle appartient à Trustup");
  });

  it("Retour arrière en tête de champ retire la dernière puce ; × retire la sienne", async () => {
    renderForm(PRIVATE_SCOPE);
    typeTitle("@gemology");
    fireEvent.click(await option("Gemology"));
    typeTitle("#seo");
    fireEvent.click(await option("SEO"));

    input().setSelectionRange(0, 0);
    press("Backspace");

    expect(categoryToken("SEO")).toBeNull();
    fireEvent.click(clientToken("Gemology")!);
    expect(clientToken("Gemology")).toBeNull();
  });

  it("créer le client : étape espace (pré-rempli) et parent, puis puce", async () => {
    createClient.mockResolvedValue({
      ok: true,
      result: { id: "c9", name: "Zest", contextId: NEXXIA.id, parentId: "c4" },
    });
    renderForm(PRIVATE_SCOPE);
    input().focus();
    typeTitle("Relancer @zest");

    fireEvent.click(await option("Créer le client « Zest »"));

    const step = screen.getByTestId("quick-syntax-step");
    expect(createClient).not.toHaveBeenCalled();
    expect(
      within(step)
        .getByRole("button", { name: "Nexxia" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(within(step).getByRole("button", { name: "HElo" }));
    fireEvent.click(within(step).getByRole("button", { name: "Créer" }));

    await waitFor(() => expect(clientToken("Zest")).toBeTruthy());
    expect(createClient).toHaveBeenCalledWith({
      name: "Zest",
      context: "Nexxia",
      parent: "HElo",
    });
    expect(input().value.trim()).toBe("Relancer");
    expect(document.activeElement).toBe(input());
  });

  it("créer une catégorie sans espace fixé : l'espace se choisit dans l'étape", async () => {
    saveCategory.mockResolvedValue({
      ok: true,
      result: { id: "k9", name: "Audit", contextId: TRUSTUP.id },
    });
    renderForm(PRIVATE_SCOPE);
    typeTitle("#audit");

    fireEvent.click(await option("Créer la catégorie « Audit »"));

    const step = screen.getByTestId("quick-syntax-step");
    const confirm = () =>
      within(step).getByRole("button", { name: "Créer" }) as HTMLButtonElement;
    expect(confirm().disabled).toBe(true);
    fireEvent.click(within(step).getByRole("button", { name: "Trustup" }));
    fireEvent.click(confirm());

    await waitFor(() => expect(categoryToken("Audit")).toBeTruthy());
    expect(saveCategory).toHaveBeenCalledWith({
      name: "Audit",
      context: "Trustup",
    });
  });

  it("créer une catégorie, espace fixé : directement dans l'espace ; refus affiché", async () => {
    saveCategory.mockResolvedValue({ ok: false, code: "category_busy" });
    renderForm(PRO_TRUSTUP);
    typeTitle("#audit");

    fireEvent.click(await option("Créer la catégorie « Audit » dans Trustup"));

    await waitFor(() =>
      expect(message()).toBe(
        "Une autre modification touchait ces catégories en même temps. Réessaie.",
      ),
    );
    expect(input().value).toBe("#audit");
  });

  it("Échap avec le menu ouvert ne remonte pas au tiroir ; un tap dans le menu laisse le focus au champ", async () => {
    const outside = vi.fn();
    document.addEventListener("keydown", outside);
    renderForm();
    typeTitle("@gemo");
    const row = await option("Gemology");

    // `false` : l'appui est annulé, le navigateur ne déplace pas le focus.
    expect(fireEvent.mouseDown(row)).toBe(false);
    press("Escape");
    expect(outside).not.toHaveBeenCalled();
    press("Escape");
    expect(outside).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", outside);
  });

  it("clients non chargés : message, envoi bloqué, ni « Aucun client » ni « Créer »", async () => {
    runAppAction.mockImplementation(async (name: string) =>
      name === "clients.list" ? { ok: false } : { ok: true, result: [] },
    );
    renderForm();
    typeTitle("@gemology");

    expect(
      await screen.findByText("Clients non chargés. Tu peux en créer."),
    ).toBeTruthy();
    expect(screen.queryByRole("option", { name: /^Créer/ })).toBeNull();
    fireEvent.submit(form());
    expect(created()).toHaveLength(0);
  });
});
