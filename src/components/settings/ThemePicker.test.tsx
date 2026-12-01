import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import messages from "../../../messages/fr.json";
import { ThemePicker } from "./ThemePicker";

function renderPicker(preference: "light" | "dark" | "system") {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <ThemePicker preference={preference} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  document.documentElement.removeAttribute("data-theme");
});
afterEach(() => {
  document.cookie = "NEXT_THEME=; Path=/; Max-Age=0";
});

describe("choix du thème", () => {
  it("un groupe de radios nommé, avec le choix courant coché", () => {
    renderPicker("system");

    expect(screen.getByRole("radiogroup", { name: "Apparence" })).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(
      (screen.getByRole("radio", { name: "Système" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
  });

  it("choisir Sombre coche le choix, pose le cookie et data-theme à l'instant", () => {
    renderPicker("system");

    fireEvent.click(screen.getByRole("radio", { name: "Sombre" }));

    expect(
      (screen.getByRole("radio", { name: "Sombre" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(document.cookie).toContain("NEXT_THEME=dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("revenir à Système retire data-theme", () => {
    renderPicker("dark");
    document.documentElement.dataset.theme = "dark";

    fireEvent.click(screen.getByRole("radio", { name: "Système" }));

    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });
});
