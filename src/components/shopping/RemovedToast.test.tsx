import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import messages from "../../../messages/fr.json";
import { TabBarHiddenContext } from "../shell/TabBarVisibility";

import { RemovedToast } from "./RemovedToast";

function renderToast(tabBarHidden?: boolean) {
  const toast = <RemovedToast item={null} onUndo={() => {}} />;
  const { container } = render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      {tabBarHidden === undefined ? (
        toast
      ) : (
        <TabBarHiddenContext value={tabBarHidden}>{toast}</TabBarHiddenContext>
      )}
    </NextIntlClientProvider>,
  );
  return container.firstElementChild as HTMLElement;
}

describe("RemovedToast", () => {
  it("sous 1024 px, se pose au-dessus du bouton rond posé sur la barre visible ; dès 1024 px, au-dessus du champ collant", () => {
    const root = renderToast(false);
    expect(root.className).toMatch(/(^|\s)bottom-toast-above-fab-bar(\s|$)/);
    expect(root.className).toContain("lg:bottom-toast-above-field-lg");
    expect(root.className).not.toContain("bottom-tabbar-reserve");
    expect(root.className).toContain("z-(--z-toast)");
  });

  it("barre cachée : descend avec le bouton rond (juste au-dessus de lui)", () => {
    const root = renderToast(true);
    expect(root.getAttribute("data-tabbar-hidden")).toBe("true");
    expect(root.className).toContain(
      "data-[tabbar-hidden=true]:bottom-toast-above-fab",
    );
  });

  it("sans contexte de barre, la barre est tenue pour visible (faux par défaut)", () => {
    expect(renderToast().getAttribute("data-tabbar-hidden")).toBe("false");
  });

  it("se repère par data-removed-toast pour que le CSS la relève au-dessus de la saisie ouverte", () => {
    expect(renderToast(false).hasAttribute("data-removed-toast")).toBe(true);
  });
});
