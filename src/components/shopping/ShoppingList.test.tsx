import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AISLE_KEYS } from "@/modules/shopping/aisles";
import type { AisleGroup, ShoppingItem } from "@/modules/shopping/list-view";

import messagesEn from "../../../messages/en.json";
import messages from "../../../messages/fr.json";

const checkShoppingItem = vi.hoisted(() => vi.fn());
const uncheckShoppingItem = vi.hoisted(() => vi.fn());
const renameShoppingItem = vi.hoisted(() => vi.fn());
const moveShoppingItemToAisle = vi.hoisted(() => vi.fn());
vi.mock("@/app/(app)/lists/shopping/actions", () => ({
  removeShoppingItem: vi.fn(),
  checkShoppingItem,
  uncheckShoppingItem,
  renameShoppingItem,
  moveShoppingItemToAisle,
  addShoppingItem: vi.fn(),
}));

import { TabBarHiddenContext } from "../shell/TabBarVisibility";
import { MoveAisleSheet } from "./MoveAisleSheet";
import { RenameItemSheet } from "./RenameItemSheet";
import { ShoppingList } from "./ShoppingList";
import { ShoppingQuickAdd } from "./ShoppingQuickAdd";

function item(id: string, label: string, over: Partial<ShoppingItem> = {}) {
  return {
    id,
    label,
    aisleKey: "produce",
    checkedAt: null,
    addedByGuest: false,
    ...over,
  } satisfies ShoppingItem;
}

const AISLES: AisleGroup[] = [
  {
    aisleKey: "drinks",
    items: [item("b1", "Eau", { aisleKey: "drinks" })],
  },
  {
    aisleKey: "produce",
    items: [
      item("p1", "Pommes"),
      item("p2", "Carottes"),
      item("p3", "Poires", { checkedAt: new Date("2026-11-20T10:00:00Z") }),
    ],
  },
];

function renderList(aisles: AisleGroup[] = AISLES, quickAdd?: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <ShoppingList
        aisles={aisles}
        order={[...AISLE_KEYS]}
        quickAdd={quickAdd}
      />
    </NextIntlClientProvider>,
  );
}

const rowLabels = (section: HTMLElement) =>
  within(section)
    .getAllByRole("checkbox")
    .map((row) => row.textContent);

// Un appel laissé en attente retient les transitions des tests suivants (gotchas) : résolu en fin de test.
const open: Array<() => void> = [];
function pendingCall(mock: ReturnType<typeof vi.fn>) {
  mock.mockReturnValue(
    new Promise((resolve) =>
      open.push(() => resolve({ ok: true, result: null })),
    ),
  );
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await act(async () => {
    for (const resolve of open.splice(0)) resolve();
  });
  vi.clearAllMocks();
});

describe("ShoppingList", () => {
  it("n'affiche que les rayons reçus, dans l'ordre de l'utilisateur", () => {
    renderList();
    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual([
      expect.stringContaining("Boissons"),
      expect.stringContaining("Fruits et légumes"),
    ]);
    expect(screen.queryByText("Surgelés")).toBeNull();
  });

  it("un tap coche sur place (barré), le réordonnancement attend 600 ms sans nouveau tap", () => {
    vi.useFakeTimers();
    pendingCall(checkShoppingItem);
    renderList();
    const section = screen.getByRole("region", { name: /Fruits et légumes/ });
    expect(rowLabels(section)).toEqual(["Pommes", "Carottes", "Poires"]);

    fireEvent.click(within(section).getByRole("checkbox", { name: "Pommes" }));

    // Aucun await : coché tout de suite, ordre inchangé.
    expect(checkShoppingItem).toHaveBeenCalledWith("p1");
    const pommes = within(section).getByRole("checkbox", { name: "Pommes" });
    expect(pommes.getAttribute("aria-checked")).toBe("true");
    expect(pommes.classList.contains("line-through")).toBe(true);
    expect(rowLabels(section)).toEqual(["Pommes", "Carottes", "Poires"]);

    act(() => {
      vi.advanceTimersByTime(599);
    });
    expect(rowLabels(section)).toEqual(["Pommes", "Carottes", "Poires"]);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(rowLabels(section)).toEqual(["Carottes", "Poires", "Pommes"]);
    vi.useRealTimers();
  });

  it("un décoché reste sur place puis remonte au-dessus des cochés après 600 ms", () => {
    vi.useFakeTimers();
    pendingCall(uncheckShoppingItem);
    renderList([
      {
        aisleKey: "produce",
        items: [
          item("p1", "Pommes"),
          item("p3", "Poires", { checkedAt: new Date("2026-11-20T10:00:00Z") }),
          item("p2", "Carottes", {
            checkedAt: new Date("2026-11-20T11:00:00Z"),
          }),
        ],
      },
    ]);
    const section = screen.getByRole("region", { name: /Fruits et légumes/ });
    fireEvent.click(
      within(section).getByRole("checkbox", { name: "Carottes" }),
    );
    expect(rowLabels(section)).toEqual(["Pommes", "Poires", "Carottes"]);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(rowLabels(section)).toEqual(["Pommes", "Carottes", "Poires"]);
    vi.useRealTimers();
  });

  it("un échec après le réordonnancement rend la ligne à son état (aria-checked)", async () => {
    vi.useFakeTimers();
    let fail: (value: { ok: false }) => void = () => {};
    checkShoppingItem.mockReturnValue(
      new Promise((resolve) => {
        fail = resolve;
      }),
    );
    renderList();
    const section = screen.getByRole("region", { name: /Fruits et légumes/ });
    fireEvent.click(within(section).getByRole("checkbox", { name: "Pommes" }));
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(rowLabels(section)).toEqual(["Carottes", "Poires", "Pommes"]);
    await act(async () => {
      fail({ ok: false });
    });
    expect(
      within(section)
        .getByRole("checkbox", { name: "Pommes" })
        .getAttribute("aria-checked"),
    ).toBe("false");
    expect(rowLabels(section)).toEqual(["Pommes", "Carottes", "Poires"]);
    vi.useRealTimers();
  });

  it("cocher le dernier article d'un rayon ne le replie jamais", () => {
    vi.useFakeTimers();
    pendingCall(checkShoppingItem);
    renderList([{ aisleKey: "produce", items: [item("p1", "Pommes")] }]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Pommes" }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(
      screen
        .getByRole("checkbox", { name: "Pommes" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.queryByRole("button", { name: /Fruits et légumes/ }),
    ).toBeNull();
    vi.useRealTimers();
  });

  it("un rayon replié à l'ouverture reste inchangé pendant une rafale dans un autre rayon", () => {
    vi.useFakeTimers();
    pendingCall(checkShoppingItem);
    renderList([
      {
        aisleKey: "drinks",
        items: [item("b1", "Eau", { aisleKey: "drinks" })],
      },
      {
        aisleKey: "produce",
        items: [
          item("p3", "Poires", { checkedAt: new Date("2026-11-20T10:00:00Z") }),
        ],
      },
    ]);
    const fold = screen.getByRole("button", { name: /^Fruits et légumes/ });
    fireEvent.click(screen.getByRole("checkbox", { name: "Eau" }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("checkbox", { name: "Poires" })).toBeNull();
    // aria-controls reste valide : le <ul> est dans le DOM, masqué.
    expect(
      document.getElementById(fold.getAttribute("aria-controls")!)?.hidden,
    ).toBe(true);
    vi.useRealTimers();
  });

  it("une rafale de taps ne bouge rien tant que l'utilisateur enchaîne", () => {
    vi.useFakeTimers();
    pendingCall(checkShoppingItem);
    renderList([
      {
        aisleKey: "produce",
        items: [
          item("p1", "Pommes"),
          item("p2", "Carottes"),
          item("p4", "Kiwis"),
        ],
      },
    ]);
    const section = screen.getByRole("region", { name: /Fruits et légumes/ });

    fireEvent.click(within(section).getByRole("checkbox", { name: "Pommes" }));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fireEvent.click(
      within(section).getByRole("checkbox", { name: "Carottes" }),
    );
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(rowLabels(section)).toEqual(["Pommes", "Carottes", "Kiwis"]);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(rowLabels(section)).toEqual(["Kiwis", "Pommes", "Carottes"]);
    vi.useRealTimers();
  });

  it("la progression affiche les restants sur le total, et les compteurs de rayon sont lisibles", () => {
    renderList();
    expect(screen.getByText("3 restants sur 4")).toBeTruthy();
    const section = screen.getByRole("region", { name: /Fruits et légumes/ });
    expect(within(section).getByText("2 à acheter")).toBeTruthy();
  });

  it("rayon replié : « Tout coché » à la place du compteur, en français et en anglais", () => {
    const all = [
      {
        aisleKey: "produce" as const,
        items: [
          item("p1", "Pommes", { checkedAt: new Date("2026-11-20T10:00:00Z") }),
        ],
      },
    ];
    const { unmount } = renderList(all);
    const section = screen.getByRole("region", { name: /Fruits et légumes/ });
    expect(within(section).getByText("Tout coché")).toBeTruthy();
    expect(within(section).queryByText(/à acheter/)).toBeNull();
    unmount();
    render(
      <NextIntlClientProvider locale="en" messages={messagesEn}>
        <ShoppingList aisles={all} order={[...AISLE_KEYS]} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("All checked")).toBeTruthy();
  });

  it("un rayon entièrement coché est replié, dépliable d'un tap (aria-expanded)", () => {
    renderList([
      {
        aisleKey: "produce",
        items: [
          item("p1", "Pommes", { checkedAt: new Date("2026-11-20T10:00:00Z") }),
        ],
      },
    ]);
    expect(screen.queryByRole("checkbox", { name: "Pommes" })).toBeNull();
    const toggle = screen.getByRole("button", { name: /Fruits et légumes/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.classList.contains("min-h-11")).toBe(true);

    fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("checkbox", { name: "Pommes" })).toBeTruthy();
  });

  it("un tap sur un article coché le décoche", () => {
    pendingCall(uncheckShoppingItem);
    renderList();
    const poires = screen.getByRole("checkbox", { name: "Poires" });
    expect(poires.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(poires);
    expect(uncheckShoppingItem).toHaveBeenCalledWith("p3");
    expect(
      screen
        .getByRole("checkbox", { name: "Poires" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("l'échec rend l'article à son état et affiche « Pas enregistré »", async () => {
    checkShoppingItem.mockResolvedValue({ ok: false });
    renderList();
    const section = screen.getByRole("region", { name: /Fruits et légumes/ });
    await act(async () => {
      fireEvent.click(
        within(section).getByRole("checkbox", { name: "Pommes" }),
      );
    });
    await waitFor(() =>
      expect(
        within(section)
          .getByRole("checkbox", { name: "Pommes" })
          .getAttribute("aria-checked"),
      ).toBe("false"),
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /Pas enregistré/,
    );
  });

  it("une action qui lève rend aussi l'article à son état avec le message", async () => {
    checkShoppingItem.mockRejectedValue(new Error("panne"));
    renderList();
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Pommes" }));
    });
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /Pas enregistré/,
    );
  });

  it("ignore un second tap sur l'article tant que l'appel est en cours", () => {
    pendingCall(checkShoppingItem);
    renderList();
    const row = screen.getByRole("checkbox", { name: "Pommes" });
    fireEvent.click(row);
    fireEvent.click(screen.getByRole("checkbox", { name: "Pommes" }));
    expect(checkShoppingItem).toHaveBeenCalledTimes(1);
    expect(uncheckShoppingItem).not.toHaveBeenCalled();
  });

  it("zone tactile d'au moins 44 px sur chaque ligne", () => {
    renderList();
    for (const row of screen.getAllByRole("checkbox")) {
      expect(row.classList.contains("min-h-11")).toBe(true);
    }
  });

  it("« Vider les cochés » n'apparaît que s'il y a des cochés, avec leur nombre", () => {
    const { unmount } = renderList();
    expect(
      screen.getByRole("button", { name: "Vider les cochés (1)" }),
    ).toBeTruthy();
    unmount();
    renderList([{ aisleKey: "produce", items: [item("p1", "Pommes")] }]);
    expect(
      screen.queryByRole("button", { name: /Vider les cochés/ }),
    ).toBeNull();
  });

  it("chaque ligne a son menu de 44 px", () => {
    renderList();
    expect(
      screen.getAllByRole("button", { name: /^Actions pour/ }),
    ).toHaveLength(4);
  });

  describe("ajout d'article (BRAIN-83)", () => {
    const stubViewport = (desktop: boolean) =>
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: desktop && query.includes("min-width: 1024px"),
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
    const renderWithQuickAdd = () => renderList(AISLES, <ShoppingQuickAdd />);

    it("sous 1024 px : bouton rond, aucun champ collant", () => {
      stubViewport(false);
      const { container } = renderWithQuickAdd();
      expect(
        screen.getByRole("button", { name: "Ajouter un article" }),
      ).toBeTruthy();
      expect(container.querySelector("[data-quick-add]")).toBeNull();
    });

    it("dès 1024 px : champ collant, pas de bouton rond", () => {
      stubViewport(true);
      const { container } = renderWithQuickAdd();
      expect(container.querySelector("[data-quick-add]")).not.toBeNull();
      expect(
        screen.queryByRole("button", { name: "Ajouter un article" }),
      ).toBeNull();
    });

    it("réserve la place du bouton rond sous la liste, sous 1024 px seulement", () => {
      stubViewport(false);
      const { container } = renderList();
      const root = container.firstElementChild as HTMLElement;
      expect(root.className).toContain("max-lg:pb-fab-reserve-above-bar");
    });

    it("barre cachée : réserve réduite au bouton sur la zone de sécurité et réserve de la barre reprise", () => {
      stubViewport(false);
      const { container } = render(
        <NextIntlClientProvider locale="fr" messages={messages}>
          <TabBarHiddenContext value={true}>
            <ShoppingList
              aisles={AISLES}
              order={[...AISLE_KEYS]}
              quickAdd={null}
            />
          </TabBarHiddenContext>
        </NextIntlClientProvider>,
      );
      const root = container.firstElementChild as HTMLElement;
      expect(root.getAttribute("data-tabbar-hidden")).toBe("true");
      expect(root.className).toContain(
        "max-lg:data-[tabbar-hidden=true]:pb-fab-reserve",
      );
      expect(root.className).toContain(
        "max-lg:data-[tabbar-hidden=true]:-mb-tabbar-reserve",
      );
    });
  });

  it("état vide : une phrase, aucun rayon, et le champ d'ajout reste là", () => {
    renderList([], <input aria-label="Ajouter" />);
    expect(screen.getByText(messages.shopping.list.empty)).toBeTruthy();
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
    expect(screen.getByLabelText("Ajouter")).toBeTruthy();
  });

  describe("indicateur « Enregistrement… »", () => {
    function deferred() {
      let resolve: (value: unknown) => void = () => {};
      const promise = new Promise((r) => {
        resolve = r;
      });
      return { promise, resolve };
    }
    const statusOf = (row: HTMLElement) =>
      within(row).queryByTestId("saving-status");
    const rowOf = (name: string) =>
      screen.getByRole("checkbox", { name }).parentElement!.parentElement!;
    const advance = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms);
      });

    it("coche lente : rien à 999 ms, « Enregistrement… » à 1 s dans la seule ligne tapée, vide après la réponse (même nœud)", async () => {
      vi.useFakeTimers();
      const call = deferred();
      checkShoppingItem.mockReturnValue(call.promise);
      renderList();
      fireEvent.click(screen.getByRole("checkbox", { name: "Pommes" }));
      const region = statusOf(rowOf("Pommes"))!;
      advance(999);
      expect(region.textContent).toBe("");
      advance(1);
      expect(region.textContent).toBe("Enregistrement…");
      expect(statusOf(rowOf("Carottes"))!.textContent).toBe("");
      expect(screen.getAllByText("Enregistrement…")).toHaveLength(1);
      await act(async () => {
        call.resolve({ ok: true, result: null });
      });
      expect(region.textContent).toBe("");
      expect(statusOf(rowOf("Pommes"))).toBe(region);
    });

    it("après un échec : région vide et « Pas enregistré, réessaie. »", async () => {
      vi.useFakeTimers();
      const call = deferred();
      checkShoppingItem.mockReturnValue(call.promise);
      renderList();
      fireEvent.click(screen.getByRole("checkbox", { name: "Pommes" }));
      advance(1000);
      await act(async () => {
        call.resolve({ ok: false });
      });
      expect(statusOf(rowOf("Pommes"))!.textContent).toBe("");
      expect(screen.getByRole("alert").textContent).toBe(
        "Pas enregistré, réessaie.",
      );
    });

    it("ligne A rapide, ligne B lente : aucun texte sur A à 1 s", async () => {
      vi.useFakeTimers();
      const a = deferred();
      const b = deferred();
      checkShoppingItem.mockImplementation((id: string) =>
        id === "p1" ? a.promise : b.promise,
      );
      renderList();
      fireEvent.click(screen.getByRole("checkbox", { name: "Pommes" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Carottes" }));
      advance(200);
      await act(async () => {
        a.resolve({ ok: true, result: null });
      });
      advance(1000);
      expect(statusOf(rowOf("Pommes"))!.textContent).toBe("");
      expect(statusOf(rowOf("Carottes"))!.textContent).toBe("Enregistrement…");
      await act(async () => {
        b.resolve({ ok: true, result: null });
      });
    });

    it("ligne A en échec rapide, ligne B lente : le message d'échec de A s'affiche sans attendre B", async () => {
      vi.useFakeTimers();
      const a = deferred();
      const b = deferred();
      checkShoppingItem.mockImplementation((id: string) =>
        id === "p1" ? a.promise : b.promise,
      );
      renderList();
      fireEvent.click(screen.getByRole("checkbox", { name: "Pommes" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Carottes" }));
      await act(async () => {
        a.resolve({ ok: false });
      });
      expect(screen.getByRole("alert").textContent).toBe(
        "Pas enregistré, réessaie.",
      );
      await act(async () => {
        b.resolve({ ok: true, result: null });
      });
    });

    const sheetItem = item("p1", "Pommes");
    const renderSheet = (node: React.ReactNode) =>
      render(
        <NextIntlClientProvider locale="fr" messages={messages}>
          {node}
        </NextIntlClientProvider>,
      );

    it("feuille Renommer : rien à 999 ms, texte à 1 s, vide après la réponse ; après un échec, message d'erreur", async () => {
      vi.useFakeTimers();
      const call = deferred();
      renameShoppingItem.mockReturnValue(call.promise);
      renderSheet(
        <RenameItemSheet
          item={sheetItem}
          open
          onOpenChange={vi.fn()}
          returnFocusRef={{ current: null }}
        />,
      );
      const input = screen.getByRole("textbox");
      fireEvent.change(input, { target: { value: "Poires" } });
      fireEvent.submit(input.closest("form")!);
      const region = screen.getByTestId("saving-status");
      advance(999);
      expect(region.textContent).toBe("");
      advance(1);
      expect(region.textContent).toBe("Enregistrement…");
      await act(async () => {
        call.resolve({ ok: false });
      });
      advance(50);
      expect(screen.getByTestId("saving-status")).toBe(region);
      expect(region.textContent).toBe("");
      expect(screen.getByRole("alert").textContent).toBe(
        "Pas enregistré, réessaie.",
      );
    });

    it("feuille Changer de rayon : rien à 999 ms, texte à 1 s, vide après la réponse ; après un échec, message d'erreur", async () => {
      vi.useFakeTimers();
      const call = deferred();
      moveShoppingItemToAisle.mockReturnValue(call.promise);
      renderSheet(
        <MoveAisleSheet
          item={sheetItem}
          open
          onOpenChange={vi.fn()}
          returnFocusRef={{ current: null }}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: /Boissons/ }));
      const region = screen.getByTestId("saving-status");
      advance(999);
      expect(region.textContent).toBe("");
      advance(1);
      expect(region.textContent).toBe("Enregistrement…");
      await act(async () => {
        call.resolve({ ok: false });
      });
      advance(50);
      expect(screen.getByTestId("saving-status")).toBe(region);
      expect(region.textContent).toBe("");
      expect(screen.getByRole("alert").textContent).toBe(
        "Pas enregistré, réessaie.",
      );
    });
  });
});
