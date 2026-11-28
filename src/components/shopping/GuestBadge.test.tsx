import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import messagesEn from "../../../messages/en.json";
import messages from "../../../messages/fr.json";
import { GuestBadge } from "./GuestBadge";
import { ShoppingItemRow } from "./ShoppingItemRow";

function renderBadge(locale: "fr" | "en" = "fr") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "fr" ? messages : messagesEn}
    >
      <GuestBadge />
    </NextIntlClientProvider>,
  );
}

describe("GuestBadge", () => {
  it("affiche « invité » en français et « guest » en anglais (texte traduit)", () => {
    const { unmount } = renderBadge("fr");
    expect(screen.getByText("invité")).toBeTruthy();
    unmount();
    renderBadge("en");
    expect(screen.getByText("guest")).toBeTruthy();
  });

  it("est une pastille de la charte (fond et encre chip-neutral), sans image ni lien", () => {
    const { container } = renderBadge();
    const badge = screen.getByText("invité");
    expect(badge.className).toContain("bg-chip-neutral");
    expect(badge.className).toContain("text-chip-neutral-foreground");
    expect(badge.className).toContain("shrink-0");
    expect(container.querySelector("img, a, svg")).toBeNull();
  });
});

describe("ligne du propriétaire avec la pastille", () => {
  const row = (addedByGuest: boolean, showGuestBadge?: boolean) =>
    render(
      <NextIntlClientProvider locale="fr" messages={messages}>
        <ShoppingItemRow
          item={{
            id: "i1",
            label: "Pain",
            aisleKey: "bakery",
            checkedAt: null,
            addedByGuest,
          }}
          failed={false}
          onToggle={() => undefined}
          showGuestBadge={showGuestBadge}
        />
      </NextIntlClientProvider>,
    );

  it("un article ajouté par un invité porte la pastille, dans le bouton de la ligne (zone tactile inchangée)", () => {
    row(true);
    const checkbox = screen.getByRole("checkbox");
    expect(checkbox.textContent).toContain("Pain");
    expect(checkbox.textContent).toContain("invité");
    expect(checkbox.className).toContain("min-h-11");
  });

  it("un article du propriétaire n'en porte pas", () => {
    row(false);
    expect(screen.queryByText("invité")).toBeNull();
  });

  it("l'écran de l'invité peut la masquer", () => {
    row(true, false);
    expect(screen.queryByText("invité")).toBeNull();
  });
});
