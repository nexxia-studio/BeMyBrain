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

import type { WishlistItem } from "@/modules/wishlist/queries";

import messagesEn from "../../../messages/en.json";
import messages from "../../../messages/fr.json";

const actions = vi.hoisted(() => ({
  addWishlistItem: vi.fn(),
  updateWishlistItem: vi.fn(),
  markPurchased: vi.fn(),
  removeWishlistItem: vi.fn(),
  previewLink: vi.fn(),
}));
vi.mock("@/app/(app)/lists/wishlist/actions", () => actions);
vi.mock("@/app/(app)/lists/wishlist/category-actions", () => ({
  saveWishlistCategory: vi.fn(),
  removeWishlistCategory: vi.fn(),
}));

import { WishlistList } from "./WishlistList";

const CATEGORIES = [
  { id: "c-tech", label: "Tech", key: "tech", isOther: false },
  { id: "c-other", label: "Autre", key: "other", isOther: true },
];

function wish(id: string, title: string, over: Partial<WishlistItem> = {}) {
  return {
    id,
    title,
    url: null,
    imageUrl: null,
    brand: null,
    priceCents: null,
    priority: "medium",
    categoryId: "c-tech",
    purchasedAt: null,
    createdAt: new Date("2026-11-20T10:00:00Z"),
    ...over,
  } satisfies WishlistItem;
}

function renderList(
  open: WishlistItem[],
  purchased: WishlistItem[] = [],
  locale: "fr" | "en" = "fr",
) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "fr" ? messages : messagesEn}
    >
      <WishlistList open={open} purchased={purchased} categories={CATEGORIES} />
    </NextIntlClientProvider>,
  );
}

// Appel en attente, résolu en fin de test : une action laissée pendante retiendrait les transitions des tests
// suivants (docs/gotchas.md).
let release: Array<() => void> = [];
function pendingCall(mock: ReturnType<typeof vi.fn>) {
  mock.mockReturnValue(
    new Promise((resolve) => release.push(() => resolve({ ok: true }))),
  );
}

const plain = (s: string | null) => (s ?? "").replace(/[  ]/g, " ");

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => {
    for (const r of release) r();
  });
  release = [];
  vi.clearAllMocks();
});

describe("WishlistList", () => {
  it("ouvre le gestionnaire de catégories avec le nombre d'envies reclassées", () => {
    renderList(
      [wish("a", "Casque")],
      [wish("c", "Tapis", { purchasedAt: new Date() })],
    );

    fireEvent.click(
      screen.getByRole("button", { name: messages.categories.manager.open }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: messages.categories.manager.remove.replace("{name}", "Tech"),
      }),
    );

    expect(
      within(screen.getByRole("dialog")).getByText(
        /2 envies passeront en « Autre »/,
      ),
    ).toBeTruthy();
  });

  it("liste les envies non achetées dans l'ordre reçu, achetées dans une section repliée", () => {
    renderList(
      [wish("a", "Casque"), wish("b", "Lampe")],
      [wish("c", "Tapis", { purchasedAt: new Date("2026-11-21T10:00:00Z") })],
    );

    const rows = screen
      .getAllByRole("checkbox")
      .map((r) => r.getAttribute("aria-checked"));
    expect(screen.getByRole("checkbox", { name: "Casque" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Lampe" })).toBeTruthy();
    expect(rows).toEqual(["false", "false"]);
    expect(screen.queryByRole("checkbox", { name: "Tapis" })).toBeNull();
    const toggle = screen.getByRole("button", { name: /Acheté/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen
        .getByRole("checkbox", { name: "Tapis" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("un tap sur le texte de la ligne ne coche rien ; seul le rond coche", () => {
    pendingCall(actions.markPurchased);
    renderList([wish("a", "Casque")]);

    fireEvent.click(screen.getByText("Casque"));
    expect(actions.markPurchased).not.toHaveBeenCalled();

    const box = screen.getByRole("checkbox", { name: "Casque" });
    expect(box.className).toContain("size-11");
    fireEvent.click(box);
    expect(actions.markPurchased).toHaveBeenCalledTimes(1);
  });

  it("un tap coche sur place, puis l'envie passe dans la section « Acheté » repliée après 600 ms", () => {
    vi.useFakeTimers();
    pendingCall(actions.markPurchased);
    renderList([wish("a", "Casque"), wish("b", "Lampe")]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Casque" }));

    // Aucun await : coché tout de suite, toujours à sa place.
    expect(actions.markPurchased).toHaveBeenCalledWith("a", true);
    expect(
      screen
        .getByRole("checkbox", { name: "Casque" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.queryByRole("checkbox", { name: "Casque" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Lampe" })).toBeTruthy();
    expect(screen.getByText("1 envie achetée")).toBeTruthy();
  });

  it("un échec rend l'envie à son état et affiche « Pas enregistré »", async () => {
    actions.markPurchased.mockResolvedValue({ ok: false });
    renderList([wish("a", "Casque")]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Casque" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Pas enregistré, réessaie.",
    );
    await waitFor(() =>
      expect(
        screen
          .getByRole("checkbox", { name: "Casque" })
          .getAttribute("aria-checked"),
      ).toBe("false"),
    );
  });

  it("un appel qui lève (panne, pare-feu) donne le même retour à l'état d'avant", async () => {
    actions.markPurchased.mockRejectedValue(new Error("réseau"));
    renderList([wish("a", "Casque")]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Casque" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    await waitFor(() =>
      expect(
        screen
          .getByRole("checkbox", { name: "Casque" })
          .getAttribute("aria-checked"),
      ).toBe("false"),
    );
  });

  it("un tap sur une envie achetée la décoche", () => {
    vi.useFakeTimers();
    pendingCall(actions.markPurchased);
    renderList([], [wish("c", "Tapis", { purchasedAt: new Date() })]);
    fireEvent.click(screen.getByRole("button", { name: /Acheté/ }));

    fireEvent.click(screen.getByRole("checkbox", { name: "Tapis" }));

    expect(actions.markPurchased).toHaveBeenCalledWith("c", false);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(
      screen
        .getByRole("checkbox", { name: "Tapis" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("affiche le prix saisi en euros, en fr et en en", () => {
    const item = wish("a", "Casque", { priceCents: 1990 });
    const fr = renderList([item]);
    expect(plain(fr.container.textContent)).toContain("19,90 €");
    fr.unmount();

    const en = renderList([item], [], "en");
    expect(en.container.textContent).toContain("€19.90");
  });

  it("montre catégorie et priorité, et un lien sûr vers le produit", () => {
    renderList([
      wish("a", "Casque", {
        url: "https://boutique.example.test/casque",
        priority: "high",
      }),
    ]);
    const row = screen.getByRole("checkbox", { name: "Casque" });

    expect(row.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getAllByText("Tech").length).toBeGreaterThan(0);
    expect(within(row.closest("li")!).getByText("Haute")).toBeTruthy();
    const link = screen.getByRole("link", {
      name: "Ouvrir le lien de « Casque »",
    });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("href")).toBe(
      "https://boutique.example.test/casque",
    );
  });

  it("l'image d'une envie porte no-referrer et chargement différé", () => {
    const { container } = renderList([
      wish("a", "Casque", { imageUrl: "https://img.example.test/a.jpg" }),
    ]);
    const img = container.querySelector("ul img")!;
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(img.getAttribute("loading")).toBe("lazy");
  });

  it("ne cache aucune envie en dehors des deux sections et affiche l'état vide", () => {
    renderList([]);
    expect(screen.getByText(/Ta wishlist est vide/)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("n'a ni bouton d'ajout flottant ni bouton rond : le formulaire d'ajout est en tête de liste", () => {
    const { container } = renderList([wish("a", "Casque")]);
    const form = container.querySelector("form[data-wishlist-form='add']")!;
    expect(form).not.toBeNull();
    expect(container.querySelector(".fixed")).toBeNull();
    const roundAdd = screen
      .getAllByRole("button")
      .filter(
        (b) =>
          /rounded-full/.test(b.className) &&
          /Ajouter/.test(b.textContent ?? ""),
      );
    expect(roundAdd).toHaveLength(0);
    // Le formulaire précède la liste.
    expect(
      form.compareDocumentPosition(
        screen.getByRole("checkbox", { name: "Casque" }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("ajoute par le formulaire : action d'ajout, message du module traduit en cas de refus", async () => {
    actions.addWishlistItem.mockResolvedValue({
      ok: false,
      code: "invalid_price",
    });
    renderList([]);
    fireEvent.change(screen.getByLabelText("Titre"), {
      target: { value: "Casque" },
    });
    fireEvent.change(screen.getByLabelText("Prix (€)"), {
      target: { value: "abc" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));

    await waitFor(() =>
      expect(actions.addWishlistItem).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Casque", price: "abc" }),
      ),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Le prix doit être en euros",
    );
  });

  it("supprime après confirmation, jamais au simple choix du menu", async () => {
    actions.removeWishlistItem.mockResolvedValue({ ok: true });
    renderList([wish("a", "Casque")]);

    fireEvent.click(
      screen.getByRole("button", { name: "Actions pour « Casque »" }),
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Supprimer" }));
    expect(actions.removeWishlistItem).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Supprimer" });
    expect(confirm.className).toContain("bg-destructive");
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(actions.removeWishlistItem).toHaveBeenCalledWith("a"),
    );
  });

  it("modifie par la feuille : formulaire prérempli et action de modification", async () => {
    actions.updateWishlistItem.mockResolvedValue({ ok: true });
    renderList([wish("a", "Casque", { priceCents: 1990 })]);

    fireEvent.click(
      screen.getByRole("button", { name: "Actions pour « Casque »" }),
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Modifier" }));
    const dialog = await screen.findByRole("dialog");
    const price = within(dialog).getByLabelText("Prix (€)") as HTMLInputElement;
    expect(price.value).toBe("19,90");
    fireEvent.change(price, { target: { value: "25" } });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Enregistrer" }),
    );

    await waitFor(() =>
      expect(actions.updateWishlistItem).toHaveBeenCalledWith(
        "a",
        expect.objectContaining({ price: "25", title: "Casque" }),
      ),
    );
  });
});
