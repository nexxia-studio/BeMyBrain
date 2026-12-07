import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CategorySpace } from "@/modules/tasks/categories-screen";
import type { TaskCategory } from "@/modules/tasks/queries";

import messages from "../../../messages/fr.json";
import { CategoryList, type CategoryActions } from "./CategoryList";

// Consigne de placement passée à Base UI (la géométrie n'existe pas en jsdom, voir ChoiceChip.test.tsx).
const positionerProps = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock("@base-ui/react/menu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@base-ui/react/menu")>();
  const { createElement } = await import("react");
  const Original = actual.Menu.Positioner;
  function Positioner(props: Record<string, unknown>) {
    positionerProps.push(props);
    return createElement(Original, props);
  }
  return { ...actual, Menu: { ...actual.Menu, Positioner } };
});

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

const cat = (
  id: string,
  name: string,
  position: number,
  over: Partial<TaskCategory> = {},
): TaskCategory => ({
  id,
  name,
  position,
  contextId: "s-nexxia",
  archived: false,
  ...over,
});

const NEXXIA: CategorySpace = {
  id: "s-nexxia",
  name: "Nexxia",
  categories: [
    cat("c-seo", "SEO", 0),
    cat("c-dev", "Développement", 1),
    cat("c-admin", "Admin", 2),
    cat("c-old", "Ancienne", 3, { archived: true }),
  ],
};
const TRUSTUP: CategorySpace = {
  id: "s-trust",
  name: "Trustup",
  categories: [],
};
const VINIZ: CategorySpace = { id: "s-viniz", name: "Viniz", categories: [] };

const ok = { ok: true as const, result: null };
let actions: CategoryActions;

beforeEach(() => {
  vi.clearAllMocks();
  actions = {
    save: vi.fn().mockResolvedValue(ok),
    move: vi.fn().mockResolvedValue(ok),
    archive: vi.fn().mockResolvedValue(ok),
    unarchive: vi.fn().mockResolvedValue(ok),
    createStarter: vi.fn().mockResolvedValue(ok),
  };
});

function setup(spaces: CategorySpace[]) {
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <CategoryList spaces={spaces} actions={actions} />
    </NextIntlClientProvider>,
  );
}

async function openMenu(name: string) {
  fireEvent.click(
    screen.getByRole("button", { name: `Actions pour « ${name} »` }),
  );
  return screen.findByRole("menu");
}

const disabled = (el: HTMLElement) =>
  el.getAttribute("aria-disabled") === "true";

describe("CategoryList", () => {
  it("liste les actives dans l'ordre et cache les archivées jusqu'à l'interrupteur", () => {
    setup([NEXXIA]);

    const list = screen.getByRole("list", { name: "Catégories de Nexxia" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["SEO", "Développement", "Admin"]);

    const toggle = screen.getByRole("switch", { name: "Archivées" });
    fireEvent.click(toggle);

    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    expect(rows[3].textContent).toContain("Ancienne (archivée)");
  });

  it("Monter désactivé sur la première, Descendre sur la dernière active", async () => {
    setup([NEXXIA]);

    let menu = await openMenu("SEO");
    expect(
      disabled(within(menu).getByRole("menuitem", { name: "Monter" })),
    ).toBe(true);
    expect(
      disabled(within(menu).getByRole("menuitem", { name: "Descendre" })),
    ).toBe(false);
    fireEvent.keyDown(menu, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    menu = await openMenu("Admin");
    expect(
      disabled(within(menu).getByRole("menuitem", { name: "Monter" })),
    ).toBe(false);
    expect(
      disabled(within(menu).getByRole("menuitem", { name: "Descendre" })),
    ).toBe(true);
  });

  it("Descendre appelle moveCategory puis recharge", async () => {
    setup([NEXXIA]);

    const menu = await openMenu("Développement");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Descendre" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(actions.move).toHaveBeenCalledWith({
      id: "c-dev",
      direction: "down",
    });
  });

  it("ouvre le menu de ligne sous le bouton « … », retourné par collision", async () => {
    setup([NEXXIA]);

    await openMenu("SEO");

    expect(positionerProps.at(-1)).toMatchObject({
      side: "bottom",
      sideOffset: 4,
      align: "end",
    });
    expect(positionerProps.at(-1)).not.toHaveProperty("sideFlip", false);
  });

  it("archive par le menu, et désarchive une archivée", async () => {
    setup([NEXXIA]);

    let menu = await openMenu("Admin");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Archiver" }));
    await waitFor(() =>
      expect(actions.archive).toHaveBeenCalledWith({ id: "c-admin" }),
    );

    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    fireEvent.click(screen.getByRole("switch", { name: "Archivées" }));
    menu = await openMenu("Ancienne");
    expect(within(menu).queryByRole("menuitem", { name: "Monter" })).toBeNull();
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: "Désarchiver" }),
    );
    await waitFor(() =>
      expect(actions.unarchive).toHaveBeenCalledWith({ id: "c-old" }),
    );
  });

  it("un refus du serveur se dit dans la tuile, avec la traduction du code", async () => {
    actions.move = vi
      .fn()
      .mockResolvedValue({ ok: false, code: "category_busy" });
    setup([NEXXIA]);

    const menu = await openMenu("SEO");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Descendre" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Une autre modification touchait ces catégories",
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("toucher une ligne ouvre la feuille de renommage, qui enregistre par id", async () => {
    setup([NEXXIA]);

    fireEvent.click(screen.getByRole("button", { name: "Développement" }));
    const dialog = screen.getByRole("dialog", {
      name: "Renommer la catégorie",
    });
    const field = within(dialog).getByLabelText("Nom") as HTMLInputElement;
    expect(field.value).toBe("Développement");
    fireEvent.change(field, { target: { value: "Dev" } });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Enregistrer" }),
    );

    await waitFor(() =>
      expect(actions.save).toHaveBeenCalledWith({ id: "c-dev", name: "Dev" }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("dit de donner un nom quand on crée avec un nom vide, sans rien appeler", () => {
    setup([NEXXIA]);

    fireEvent.click(
      screen.getByRole("button", { name: "Ajouter une catégorie" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Nouvelle catégorie" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Créer" }));

    expect(within(dialog).getByRole("alert").textContent).toBe("Donne un nom.");
    expect(actions.save).not.toHaveBeenCalled();
  });

  it("ajoute dans l'espace du segment actif, par son nom", async () => {
    setup([NEXXIA, TRUSTUP]);

    fireEvent.click(screen.getByRole("button", { name: "Trustup" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Ajouter une catégorie" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Nouvelle catégorie" });
    fireEvent.change(within(dialog).getByLabelText("Nom"), {
      target: { value: "Facturation" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Créer" }));

    await waitFor(() =>
      expect(actions.save).toHaveBeenCalledWith({
        context: "Trustup",
        name: "Facturation",
      }),
    );
  });

  it("nom pris par une archivée : Désarchiver <nom>, nom pris dans la liste chargée", async () => {
    actions.save = vi.fn().mockResolvedValue({
      ok: false,
      code: "category_name_taken",
      archived: true,
      id: "c-old",
    });
    setup([NEXXIA]);

    fireEvent.click(
      screen.getByRole("button", { name: "Ajouter une catégorie" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Nouvelle catégorie" });
    fireEvent.change(within(dialog).getByLabelText("Nom"), {
      target: { value: "ancienne" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Créer" }));

    const button = await within(dialog).findByRole("button", {
      name: "Désarchiver Ancienne",
    });
    fireEvent.click(button);
    await waitFor(() =>
      expect(actions.unarchive).toHaveBeenCalledWith({ id: "c-old" }),
    );
  });

  it("espace Nexxia sans catégorie : départ et ajout ; le départ appelle l'action avec le nom de l'espace", async () => {
    setup([{ id: "s-nexxia", name: "Nexxia", categories: [] }]);

    expect(screen.getByText("Aucune catégorie dans Nexxia")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Ajouter une catégorie" }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Créer les catégories de départ" }),
    );

    await waitFor(() =>
      expect(actions.createStarter).toHaveBeenCalledWith({ context: "Nexxia" }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("bouton de départ absent pour un autre espace", () => {
    setup([VINIZ]);

    expect(screen.getByText("Aucune catégorie dans Viniz")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Créer les catégories de départ" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Ajouter une catégorie" }),
    ).toBeTruthy();
  });

  it("bouton de départ absent dès qu'une catégorie existe, même archivée", () => {
    setup([
      {
        id: "s-trust",
        name: "Trustup",
        categories: [
          cat("c1", "Vieille", 0, { archived: true, contextId: "s-trust" }),
        ],
      },
    ]);

    expect(
      screen.getByText("Aucune catégorie active dans Trustup"),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Créer les catégories de départ" }),
    ).toBeNull();
  });

  it("segments par espace : un seul espace → pas de segments ; deux → un segment chacun", () => {
    const { unmount } = render(
      <NextIntlClientProvider locale="fr" messages={messages}>
        <CategoryList spaces={[NEXXIA]} actions={actions} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole("group", { name: "Espace" })).toBeNull();
    unmount();

    setup([NEXXIA, TRUSTUP]);
    const group = screen.getByRole("group", { name: "Espace" });
    expect(
      within(group)
        .getAllByRole("button")
        .map((b) => [b.textContent, b.getAttribute("aria-pressed")]),
    ).toEqual([
      ["Nexxia", "true"],
      ["Trustup", "false"],
    ]);
  });

  it("aucun espace Pro : message simple", () => {
    setup([]);

    expect(screen.getByText("Aucun espace Pro pour l'instant.")).toBeTruthy();
  });
});
