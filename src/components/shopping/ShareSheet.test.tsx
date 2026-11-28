import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/fr.json";

const loadShoppingShare = vi.hoisted(() => vi.fn());
const createShoppingShareLink = vi.hoisted(() => vi.fn());
const regenerateShoppingShareLink = vi.hoisted(() => vi.fn());
const revokeShoppingShareLink = vi.hoisted(() => vi.fn());
vi.mock("@/app/(app)/lists/shopping/share-actions", () => ({
  loadShoppingShare,
  createShoppingShareLink,
  regenerateShoppingShareLink,
  revokeShoppingShareLink,
}));

import { ShareSheet } from "./ShareSheet";

// Jeton témoin : il ne doit exister que dans le texte du lien affiché et dans la valeur copiée.
const TOKEN = "Tj3kQ9xW2mZpL7vNcR5yB8dFhG1aSeU4oIuXtYwK0Jq";
const URL_TEXT = `https://bemybrain.test/l/${TOKEN}`;
const QR = "data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C%2Fsvg%3E";
const LINK = {
  ok: true,
  view: { state: "link", url: URL_TEXT, qr: QR, revealable: true },
};
const NONE = { ok: true, view: { state: "none" } };

function renderSheet() {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <ShareSheet />
    </NextIntlClientProvider>,
  );
}

async function openSheet() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Partager" }));
  });
  return screen.findByRole("dialog", { name: "Partager la liste" });
}

async function click(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element);
  });
}

const writeText = vi.fn();

beforeEach(() => {
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  Object.defineProperty(navigator, "share", {
    value: undefined,
    configurable: true,
  });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("ShareSheet", () => {
  it("le lien, le QR et Copier s'affichent à la création et à la réouverture", async () => {
    loadShoppingShare.mockResolvedValue(NONE);
    createShoppingShareLink.mockResolvedValue(LINK);
    renderSheet();
    let dialog = await openSheet();
    expect(within(dialog).queryByRole("img")).toBeNull();
    await click(within(dialog).getByRole("button", { name: "Créer un lien" }));

    dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain(URL_TEXT);
    const qr = within(dialog).getByRole("img", {
      name: /QR code du lien de partage/,
    });
    expect(qr.getAttribute("src")).toBe(QR);
    within(dialog).getByRole("button", { name: "Copier" });

    // Fermer, rouvrir : le lien revient par la lecture du serveur.
    await click(within(dialog).getAllByRole("button", { name: "Fermer" })[0]);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    loadShoppingShare.mockResolvedValue(LINK);
    dialog = await openSheet();
    expect(await within(dialog).findByText(URL_TEXT)).toBeTruthy();
    within(dialog).getByRole("img", { name: /QR code/ });
    within(dialog).getByRole("button", { name: "Copier" });
  });

  it("Copier utilise navigator.clipboard et confirme", async () => {
    loadShoppingShare.mockResolvedValue(LINK);
    renderSheet();
    const dialog = await openSheet();
    await click(await within(dialog).findByRole("button", { name: "Copier" }));
    expect(writeText).toHaveBeenCalledWith(URL_TEXT);
    expect(within(dialog).getByText("Lien copié.")).toBeTruthy();
  });

  it("la copie échoue proprement sans navigator.clipboard, ou si elle est refusée", async () => {
    loadShoppingShare.mockResolvedValue(LINK);
    renderSheet();
    const dialog = await openSheet();
    const copy = await within(dialog).findByRole("button", { name: "Copier" });

    writeText.mockRejectedValue(new DOMException("refus", "NotAllowedError"));
    await click(copy);
    expect(within(dialog).getByRole("alert").textContent).toMatch(
      /Copie impossible/,
    );

    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    await click(copy);
    expect(within(dialog).getByRole("alert").textContent).toMatch(
      /Copie impossible/,
    );
  });

  it("le partage natif n'est proposé que si navigator.share existe", async () => {
    loadShoppingShare.mockResolvedValue(LINK);
    const first = renderSheet();
    let dialog = await openSheet();
    await within(dialog).findByRole("button", { name: "Copier" });
    expect(
      within(dialog).queryByRole("button", { name: "Envoyer le lien" }),
    ).toBeNull();
    first.unmount();

    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", {
      value: share,
      configurable: true,
    });
    renderSheet();
    dialog = await openSheet();
    await click(
      await within(dialog).findByRole("button", { name: "Envoyer le lien" }),
    );
    expect(share).toHaveBeenCalledWith({ url: URL_TEXT, title: "Courses" });
  });

  it("annuler le partage natif n'affiche aucune erreur, un échec en affiche une", async () => {
    loadShoppingShare.mockResolvedValue(LINK);
    const share = vi
      .fn()
      .mockRejectedValueOnce(new DOMException("annulé", "AbortError"))
      .mockRejectedValueOnce(new Error("autre"));
    Object.defineProperty(navigator, "share", {
      value: share,
      configurable: true,
    });
    renderSheet();
    const dialog = await openSheet();
    const send = await within(dialog).findByRole("button", {
      name: "Envoyer le lien",
    });
    await click(send);
    expect(within(dialog).queryByRole("alert")).toBeNull();
    await click(send);
    expect(within(dialog).getByRole("alert").textContent).toMatch(
      /partage n'a pas abouti/,
    );
  });

  it("clé absente : « Lien actif — régénérer pour l'afficher ici » sans erreur", async () => {
    loadShoppingShare.mockResolvedValue({
      ok: true,
      view: { state: "hidden", keyRejected: false },
    });
    renderSheet();
    const dialog = await openSheet();
    expect(
      await within(dialog).findByText(
        "Lien actif — régénérer pour l'afficher ici",
      ),
    ).toBeTruthy();
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(within(dialog).queryByRole("img")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Copier" })).toBeNull();
    within(dialog).getByRole("button", { name: "Régénérer" });
    within(dialog).getByRole("button", { name: "Révoquer" });
  });

  it("un lien montré une seule fois le dit", async () => {
    loadShoppingShare.mockResolvedValue(NONE);
    createShoppingShareLink.mockResolvedValue({
      ok: true,
      view: { state: "link", url: URL_TEXT, qr: QR, revealable: false },
    });
    renderSheet();
    const dialog = await openSheet();
    await click(
      await within(dialog).findByRole("button", { name: "Créer un lien" }),
    );
    expect(dialog.textContent).toMatch(/ne pourra pas être réaffiché/);
  });

  it("régénérer demande confirmation avant d'appeler le serveur", async () => {
    loadShoppingShare.mockResolvedValue(LINK);
    regenerateShoppingShareLink.mockResolvedValue({
      ok: true,
      view: {
        state: "link",
        url: `https://bemybrain.test/l/${"N".repeat(43)}`,
        qr: QR,
        revealable: true,
      },
    });
    renderSheet();
    const dialog = await openSheet();
    await click(
      await within(dialog).findByRole("button", { name: "Régénérer" }),
    );
    expect(regenerateShoppingShareLink).not.toHaveBeenCalled();
    expect(dialog.textContent).toMatch(/L'ancien lien cessera de fonctionner/);

    await click(within(dialog).getByRole("button", { name: "Annuler" }));
    expect(regenerateShoppingShareLink).not.toHaveBeenCalled();
    expect(dialog.textContent).toContain(URL_TEXT);

    await click(within(dialog).getByRole("button", { name: "Régénérer" }));
    await click(within(dialog).getByRole("button", { name: "Régénérer" }));
    expect(regenerateShoppingShareLink).toHaveBeenCalledTimes(1);
    expect(dialog.textContent).toContain("N".repeat(43));
    expect(dialog.textContent).not.toContain(TOKEN);
  });

  it("la confirmation donne le focus à « Annuler », puis il revient au bouton d'origine", async () => {
    loadShoppingShare.mockResolvedValue(LINK);
    renderSheet();
    const dialog = await openSheet();
    await click(
      await within(dialog).findByRole("button", { name: "Révoquer" }),
    );
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Annuler" }),
    );

    await click(within(dialog).getByRole("button", { name: "Annuler" }));

    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Révoquer" }),
    );
  });

  it("révoquer demande confirmation, puis l'écran revient à « pas de lien »", async () => {
    loadShoppingShare.mockResolvedValue(LINK);
    revokeShoppingShareLink.mockResolvedValue(NONE);
    renderSheet();
    const dialog = await openSheet();
    await click(
      await within(dialog).findByRole("button", { name: "Révoquer" }),
    );
    expect(revokeShoppingShareLink).not.toHaveBeenCalled();
    expect(dialog.textContent).toMatch(/Plus personne ne pourra ouvrir/);

    await click(within(dialog).getByRole("button", { name: "Révoquer" }));
    expect(revokeShoppingShareLink).toHaveBeenCalledTimes(1);
    expect(dialog.textContent).not.toContain(TOKEN);
    within(dialog).getByRole("button", { name: "Créer un lien" });
    expect(within(dialog).queryByRole("img")).toBeNull();
  });

  it("Échap pendant une confirmation revient à la feuille sans la fermer", async () => {
    loadShoppingShare.mockResolvedValue(LINK);
    renderSheet();
    const dialog = await openSheet();
    await click(
      await within(dialog).findByRole("button", { name: "Révoquer" }),
    );
    await act(async () => {
      fireEvent.keyDown(dialog, { key: "Escape" });
    });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).toContain(URL_TEXT);
    expect(revokeShoppingShareLink).not.toHaveBeenCalled();
  });

  it("le jeton n'est écrit dans aucun attribut ni journal", async () => {
    const logs = [
      vi.spyOn(console, "log").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "error").mockImplementation(() => {}),
      vi.spyOn(console, "info").mockImplementation(() => {}),
    ];
    loadShoppingShare.mockResolvedValue(LINK);
    renderSheet();
    const dialog = await openSheet();
    await within(dialog).findByText(URL_TEXT);
    await click(within(dialog).getByRole("button", { name: "Copier" }));

    const leaks: string[] = [];
    for (const element of document.querySelectorAll("*"))
      for (const attribute of Array.from(element.attributes))
        if (attribute.value.includes(TOKEN))
          leaks.push(`${element.tagName}[${attribute.name}]`);
    expect(leaks).toEqual([]);
    // Pas de propriété `value` d'un champ non plus, ni de stockage ni d'adresse de navigation.
    for (const field of document.querySelectorAll("input, textarea"))
      expect((field as HTMLInputElement).value).not.toContain(TOKEN);
    expect(JSON.stringify(Object.entries(localStorage))).not.toContain(TOKEN);
    expect(JSON.stringify(Object.entries(sessionStorage))).not.toContain(TOKEN);
    expect(window.location.href).not.toContain(TOKEN);
    expect(JSON.stringify(logs.map((spy) => spy.mock.calls))).not.toContain(
      TOKEN,
    );
    // Le jeton n'est que dans le texte du lien.
    expect(document.body.textContent?.split(TOKEN).length).toBe(2);
  });

  it("échec de lecture, de création ou de révocation : message sans exception", async () => {
    loadShoppingShare.mockResolvedValue({ ok: false });
    renderSheet();
    const dialog = await openSheet();
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(
      /n'a pas pu être chargé/,
    );

    // Réessayer relit ; ici, pas de lien, puis la création échoue.
    loadShoppingShare.mockResolvedValue(NONE);
    await click(within(dialog).getByRole("button", { name: "Réessayer" }));
    createShoppingShareLink.mockRejectedValue(new Error("réseau"));
    await click(
      await within(dialog).findByRole("button", { name: "Créer un lien" }),
    );
    expect(within(dialog).getByRole("alert").textContent).toMatch(
      /Pas enregistré, réessaie/,
    );
    // L'écran reste utilisable.
    createShoppingShareLink.mockResolvedValue(LINK);
    await click(within(dialog).getByRole("button", { name: "Créer un lien" }));
    expect(dialog.textContent).toContain(URL_TEXT);
    expect(within(dialog).queryByRole("alert")).toBeNull();

    revokeShoppingShareLink.mockResolvedValue({ ok: false });
    await click(within(dialog).getByRole("button", { name: "Révoquer" }));
    await click(within(dialog).getByRole("button", { name: "Révoquer" }));
    expect(within(dialog).getByRole("alert").textContent).toMatch(
      /Pas enregistré, réessaie/,
    );
    // La confirmation reste ouverte pour réessayer.
    within(dialog).getByRole("button", { name: "Annuler" });
  });
});
