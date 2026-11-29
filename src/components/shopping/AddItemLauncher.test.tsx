import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/fr.json";
import { TabBarHiddenContext } from "../shell/TabBarVisibility";
import { AisleDragContext } from "./aisle-drag-context";
import { AddItemLauncher } from "./AddItemLauncher";

function renderLauncher(
  onSubmit: (label: string) => Promise<string | null>,
  tabBarHidden = false,
) {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <TabBarHiddenContext value={tabBarHidden}>
        <AddItemLauncher onSubmit={onSubmit} />
      </TabBarHiddenContext>
    </NextIntlClientProvider>,
  );
}

const button = () => screen.getByRole("button", { name: "Ajouter un article" });
const queryField = () =>
  screen.queryByRole("textbox", {
    name: "Ajouter un article",
  }) as HTMLInputElement | null;
const field = () => queryField()!;
const relay = () =>
  document.querySelector("[data-add-item-relay]") as HTMLInputElement;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AddItemLauncher", () => {
  it("le tap focalise le relais de façon synchrone, avant que le champ existe, puis le vrai champ", () => {
    const calls: { relay: boolean; fieldMounted: boolean }[] = [];
    const focus = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (
      this: HTMLElement,
      options?: FocusOptions,
    ) {
      calls.push({
        relay: this.hasAttribute("data-add-item-relay"),
        fieldMounted: queryField() !== null,
      });
      focus.call(this, options);
    });
    renderLauncher(async () => null);
    expect(queryField()).toBeNull();
    fireEvent.click(button());
    expect(calls[0]).toEqual({ relay: true, fieldMounted: false });
    expect(document.activeElement).toBe(field());
    expect(relay().getAttribute("aria-hidden")).toBe("true");
  });

  it("le bouton rond est masqué dès 1024 px par le CSS, pas seulement par le choix du rendu côté client", () => {
    // Rendu serveur : toujours la variante mobile ; sans cette classe un écran large verrait le bouton avant l'hydratation.
    renderLauncher(async () => null);
    expect(button().classList.contains("lg:hidden")).toBe(true);
  });

  it("le bouton est masqué pendant la saisie", () => {
    renderLauncher(async () => null);
    fireEvent.click(button());
    expect(
      screen.queryByRole("button", { name: "Ajouter un article" }),
    ).toBeNull();
  });

  it("Entrée ajoute l'article, vide le champ et garde le focus", async () => {
    const onSubmit = vi.fn().mockResolvedValue(null);
    renderLauncher(onSubmit);
    fireEvent.click(button());
    fireEvent.change(field(), { target: { value: "Lait" } });
    await act(async () => {
      fireEvent.submit(field().form!);
    });
    expect(onSubmit).toHaveBeenCalledWith("Lait");
    expect(field().value).toBe("");
    expect(document.activeElement).toBe(field());
  });

  it("Fermer ferme la saisie et rend le focus au bouton", () => {
    renderLauncher(async () => null);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    expect(queryField()).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("Échap ferme la saisie, même avec un texte tapé", () => {
    renderLauncher(async () => null);
    fireEvent.click(button());
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(queryField()).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("le focus qui quitte un champ vide ferme la saisie", () => {
    renderLauncher(async () => null);
    fireEvent.click(button());
    fireEvent.blur(field(), { relatedTarget: null });
    expect(queryField()).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("le focus qui quitte un champ non vide laisse la saisie ouverte", () => {
    renderLauncher(async () => null);
    fireEvent.click(button());
    fireEvent.change(field(), { target: { value: "Lait" } });
    fireEvent.blur(field(), { relatedTarget: null });
    expect(field().value).toBe("Lait");
  });

  it("le focus qui reste dans le formulaire ne ferme pas", () => {
    renderLauncher(async () => null);
    fireEvent.click(button());
    fireEvent.blur(field(), {
      relatedTarget: screen.getByRole("button", { name: "Ajouter" }),
    });
    expect(queryField()).not.toBeNull();
  });

  it("le bouton se pose sur la zone de sécurité (bottom-tabbar-offset) quand la barre est cachée, jamais sur bottom-page", () => {
    renderLauncher(async () => null, true);
    expect(button().className).toContain(
      "data-[tabbar-hidden=true]:bottom-tabbar-offset",
    );
    expect(button().className).not.toContain("bottom-page");
  });

  it("la fermeture par sortie de focus ne rend pas le focus au bouton", () => {
    renderLauncher(async () => null);
    fireEvent.click(button());
    const other = document.createElement("button");
    document.body.appendChild(other);
    other.focus();
    fireEvent.blur(field(), { relatedTarget: other });
    expect(queryField()).toBeNull();
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it("la position du bouton suit la barre d'onglets", () => {
    const { unmount } = renderLauncher(async () => null, false);
    expect(button().getAttribute("data-tabbar-hidden")).toBe("false");
    unmount();
    renderLauncher(async () => null, true);
    expect(button().getAttribute("data-tabbar-hidden")).toBe("true");
  });

  it("s'efface (invisible et inerte) pendant un glisser de rayon, et revient ensuite", () => {
    const ui = (dragging: boolean) => (
      <NextIntlClientProvider locale="fr" messages={messages}>
        <AisleDragContext value={dragging}>
          <AddItemLauncher onSubmit={async () => null} />
        </AisleDragContext>
      </NextIntlClientProvider>
    );
    const { rerender } = render(ui(false));
    expect(button().hasAttribute("inert")).toBe(false);
    expect(button().getAttribute("data-dragging")).toBe("false");

    rerender(ui(true));
    expect(button().hasAttribute("inert")).toBe(true);
    expect(button().getAttribute("data-dragging")).toBe("true");
    expect(button().className).toContain("data-[dragging=true]:opacity-0");

    rerender(ui(false));
    expect(button().hasAttribute("inert")).toBe(false);
  });
});
