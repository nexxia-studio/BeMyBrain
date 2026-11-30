import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/fr.json";
import { BucketForm, type BucketFormProps } from "./BucketForm";

const CATEGORIES = [
  { id: "c-trip", label: "Voyages", isOther: false },
  { id: "c-other", label: "Autre", isOther: true },
];

function renderForm(props: Partial<BucketFormProps> = {}) {
  const onSubmit = vi.fn().mockResolvedValue(null);
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <BucketForm
        mode="add"
        categories={CATEGORIES}
        onSubmit={onSubmit}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return props.onSubmit ?? onSubmit;
}

const title = () => screen.getByLabelText("Intitulé") as HTMLInputElement;

afterEach(() => vi.clearAllMocks());

describe("BucketForm", () => {
  it("catégorie « Autre » par défaut, intitulé limité à 120 caractères, police de 16 px et zones de 44 px", () => {
    renderForm();

    expect(
      (screen.getByLabelText("Catégorie") as HTMLSelectElement).value,
    ).toBe("c-other");
    expect(title().maxLength).toBe(120);
    expect(title().className).toContain("text-base");
    expect(title().className).toContain("min-h-11");
    expect(screen.getByRole("button", { name: "Ajouter" }).className).toContain(
      "min-h-11",
    );
  });

  it("catégorie et date passent sur deux colonnes au point de rupture de la charte, jamais par une valeur arbitraire", () => {
    renderForm();

    const grid = (screen.getByLabelText("Catégorie") as HTMLElement).closest(
      ".grid",
    );
    expect(grid?.className).toContain("sm:grid-cols-2");
    expect(grid?.className).not.toMatch(/\[\d+px\]/);
  });

  it("envoie intitulé nettoyé, catégorie et date ; la date vide est omise à l'ajout", async () => {
    const onSubmit = renderForm();
    fireEvent.change(title(), { target: { value: "  Aurores  " } });
    fireEvent.change(screen.getByLabelText("Catégorie"), {
      target: { value: "c-trip" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        title: "Aurores",
        categoryId: "c-trip",
      }),
    );

    fireEvent.change(title(), { target: { value: "Marathon" } });
    fireEvent.change(screen.getByLabelText("Date (facultative)"), {
      target: { value: "2020-05-04" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenLastCalledWith({
        title: "Marathon",
        categoryId: "c-trip",
        dueOn: "2020-05-04",
      }),
    );
  });

  it("vide l'intitulé et la date après un enregistrement", async () => {
    renderForm();
    fireEvent.change(title(), { target: { value: "Aurores" } });
    fireEvent.change(screen.getByLabelText("Date (facultative)"), {
      target: { value: "2030-01-01" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));

    await waitFor(() => expect(title().value).toBe(""));
    expect(
      (screen.getByLabelText("Date (facultative)") as HTMLInputElement).value,
    ).toBe("");
  });

  it("n'envoie rien sans intitulé", () => {
    const onSubmit = renderForm();

    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("un échec garde la saisie et affiche le message", async () => {
    renderForm({
      onSubmit: vi.fn().mockResolvedValue("Pas enregistré, réessaie."),
    });
    fireEvent.change(title(), { target: { value: "Aurores" } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    });

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Pas enregistré, réessaie.",
    );
    expect(title().value).toBe("Aurores");
  });

  it("en modification, une date vidée est envoyée à null", async () => {
    const onSubmit = renderForm({
      mode: "edit",
      initial: { title: "Aurores", categoryId: "c-trip", dueOn: "2031-03-12" },
    });
    fireEvent.change(screen.getByLabelText("Date (facultative)"), {
      target: { value: "" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        title: "Aurores",
        categoryId: "c-trip",
        dueOn: null,
      }),
    );
  });
});
