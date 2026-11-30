import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AisleGroup } from "@/modules/shopping/list-view";

import messages from "../../../messages/fr.json";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
  unstable_rethrow: () => undefined,
}));
// Faux SDK temps réel : capte l'abonnement pour y simuler un signal.
const connectSpy = vi.hoisted(() => vi.fn());
vi.mock("./ably-connection", () => ({ connect: connectSpy }));

import { GuestList } from "./GuestList";

const TOKEN = "Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmF";

const AISLES: AisleGroup[] = [
  {
    aisleKey: "dairyEggs",
    items: [
      {
        id: "a1",
        label: "Lait",
        aisleKey: "dairyEggs",
        checkedAt: null,
        addedByGuest: false,
      },
      {
        id: "a2",
        label: "Oeufs",
        aisleKey: "dairyEggs",
        checkedAt: new Date("2026-11-28T10:00:00Z"),
        addedByGuest: true,
      },
    ],
  },
];

const addItem = vi.fn();
const setChecked = vi.fn();
const getToken = vi.fn();

function renderList(aisles: AisleGroup[] = AISLES, rev = 5) {
  const tree = (a: AisleGroup[], r: number) => (
    <NextIntlClientProvider locale="fr" messages={messages}>
      <GuestList
        aisles={a}
        rev={r}
        addItem={addItem}
        setChecked={setChecked}
        getToken={getToken}
      />
    </NextIntlClientProvider>
  );
  const view = render(tree(aisles, rev));
  return {
    ...view,
    update: (a: AisleGroup[], r: number) => view.rerender(tree(a, r)),
  };
}

const field = () => screen.getByRole("textbox") as HTMLInputElement;

// Ordinateur : champ collant ; sous 1024 px (défaut de jsdom, sans matchMedia) : bouton rond.
function stubDesktop() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width: 1024px"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => {
  stubDesktop();
  getToken.mockResolvedValue({
    ok: true,
    channel: "prod:abc",
    tokenRequest: {},
  });
  addItem.mockResolvedValue({ ok: true, rev: 6 });
  setChecked.mockResolvedValue({ ok: true, rev: 6 });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("GuestList", () => {
  it("l'invité ajoute et coche, sans aucune option de suppression, renommage ni vidage", async () => {
    renderList();

    fireEvent.change(field(), { target: { value: "Pain" } });
    await act(async () => {
      fireEvent.submit(field().closest("form")!);
    });
    expect(addItem).toHaveBeenCalledWith("Pain");
    expect(field().value).toBe("");
    expect(document.activeElement).toBe(field());

    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: /Lait/ }));
    });
    expect(setChecked).toHaveBeenCalledWith("a1", true);

    const names = screen
      .getAllByRole("button")
      .map((b) => b.textContent?.toLowerCase() ?? "");
    expect(names.some((n) => n.includes("ajouter"))).toBe(true);
    for (const name of names)
      expect(name).not.toMatch(
        /supprim|retir|renomm|vider|déplac|changer de rayon|menu|delete|remove|rename|clear|move/,
      );
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("la pastille « invité » n'est pas affichée à l'invité", () => {
    renderList();
    expect(screen.queryByText("invité")).toBeNull();
  });

  it("coche en optimiste, état vérifié avant tout await", async () => {
    let resolve!: (v: unknown) => void;
    setChecked.mockReturnValue(new Promise((r) => (resolve = r)));
    renderList();

    act(() => {
      fireEvent.click(screen.getByRole("checkbox", { name: /Lait/ }));
    });
    expect(
      screen
        .getByRole("checkbox", { name: /Lait/ })
        .getAttribute("aria-checked"),
    ).toBe("true");

    await act(async () => resolve({ ok: true, rev: 6 }));
  });

  it("échec : retour à l'état précédent et « Pas enregistré, réessaie. »", async () => {
    setChecked.mockRejectedValue(new Error("réseau"));
    renderList();

    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: /Lait/ }));
    });

    expect(
      screen
        .getByRole("checkbox", { name: /Lait/ })
        .getAttribute("aria-checked"),
    ).toBe("false");
    expect(screen.getByRole("alert").textContent).toBe(
      "Pas enregistré, réessaie.",
    );
  });

  it("échec d'un ajout : la saisie est gardée et le message s'affiche", async () => {
    addItem.mockResolvedValue({ ok: false, code: "list-full" });
    renderList();

    fireEvent.change(field(), { target: { value: "Pain" } });
    await act(async () => {
      fireEvent.submit(field().closest("form")!);
    });

    expect(field().value).toBe("Pain");
    expect(screen.getByRole("alert").textContent).toContain("pleine");
  });

  it("« réessaie » quand la liste est occupée (55P03) ; la saisie est gardée", async () => {
    addItem.mockResolvedValue({ ok: false, code: "busy" });
    renderList();

    fireEvent.change(field(), { target: { value: "Pain" } });
    await act(async () => {
      fireEvent.submit(field().closest("form")!);
    });

    expect(field().value).toBe("Pain");
    expect(screen.getByRole("alert").textContent).toContain("réessaie");
  });

  it("saisie limitée à 80 caractères, police de 16 px, Entrée ajoute", () => {
    renderList();
    expect(field().maxLength).toBe(80);
    expect(field().className).toContain("text-base");
    expect(field().getAttribute("enterkeyhint")).toBe("send");
  });

  it("article retiré : message non bloquant, relecture, jamais d'écran d'erreur", async () => {
    setChecked.mockResolvedValue({ ok: false, code: "item-not-found" });
    renderList();

    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: /Lait/ }));
    });

    expect(screen.getByRole("status").textContent).toBe(
      "Cet article a été retiré de la liste.",
    );
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    // La liste et le champ restent utilisables.
    expect(screen.getByRole("checkbox", { name: /Lait/ })).toBeTruthy();
    expect(field().readOnly).toBe(false);
  });

  it("un ajout d'Antoine apparaît chez l'invité sans recharger : un signal rev plus récent relit la page", async () => {
    const view = renderList(AISLES, 5);
    await vi.waitFor(() => expect(connectSpy).toHaveBeenCalled());
    const { onSignal } = connectSpy.mock.calls[0]![0];

    act(() => onSignal({ rev: 5 }));
    expect(refresh).not.toHaveBeenCalled();
    act(() => onSignal({ rev: 6 }));
    expect(refresh).toHaveBeenCalledTimes(1);

    // Le rendu serveur relu apporte le nouvel article.
    view.update(
      [
        {
          aisleKey: "dairyEggs",
          items: [
            ...AISLES[0]!.items,
            {
              id: "a3",
              label: "Beurre",
              aisleKey: "dairyEggs",
              checkedAt: null,
              addedByGuest: false,
            },
          ],
        },
      ],
      6,
    );
    expect(screen.getByText("Beurre")).toBeTruthy();
  });

  it("le jeton du lien n'est écrit dans aucun attribut du DOM, ni dans le stockage", async () => {
    const { container } = renderList();
    fireEvent.change(field(), { target: { value: "Pain" } });
    await act(async () => {
      fireEvent.submit(field().closest("form")!);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: /Lait/ }));
    });

    // Le composant n'a jamais le jeton : les actions lui arrivent déjà liées côté serveur.
    for (const el of container.querySelectorAll("*"))
      for (const attr of Array.from(el.attributes))
        expect(attr.value).not.toContain(TOKEN);
    expect(container.innerHTML).not.toContain(TOKEN);
    expect(JSON.stringify(Object.entries(localStorage))).not.toContain(TOKEN);
    expect(JSON.stringify(Object.entries(sessionStorage))).not.toContain(TOKEN);
    expect(addItem.mock.calls.flat()).not.toContain(TOKEN);
    expect(setChecked.mock.calls.flat()).not.toContain(TOKEN);
  });

  it("ne met aucun identifiant d'article dans le DOM", () => {
    const { container } = renderList();
    expect(container.innerHTML).not.toMatch(/a1|a2/);
  });

  it("sous 1024 px : bouton rond sans réserve de barre d'onglets, pas de champ collant, saisie ouverte au tap", async () => {
    vi.unstubAllGlobals();
    const { container } = renderList();
    expect(container.querySelector("[data-quick-add]")).toBeNull();
    const fab = screen.getByRole("button", { name: "Ajouter un article" });
    expect(fab.className).toContain("bottom-tabbar-offset");
    expect(fab.className).not.toContain("bottom-page");
    expect(fab.className).not.toContain("bottom-tabbar-reserve");
    fireEvent.click(fab);
    expect(field()).toBeTruthy();
    await act(async () => {
      fireEvent.change(field(), { target: { value: "Pain" } });
      fireEvent.submit(field().closest("form")!);
    });
    expect(addItem).toHaveBeenCalledWith("Pain");
  });

  it("réserve la place du bouton rond sous la liste, sous 1024 px seulement", () => {
    const { container } = renderList();
    expect((container.firstElementChild as HTMLElement).className).toContain(
      "max-lg:pb-fab-reserve",
    );
  });

  it("liste vide : état vide, le champ d'ajout reste là", () => {
    renderList([]);
    expect(screen.getByText(/vide pour l'instant/)).toBeTruthy();
    expect(field()).toBeTruthy();
  });
});
