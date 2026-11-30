import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, type Mock, vi } from "vitest";

import { CATEGORIES_ERROR_MESSAGES } from "@/modules/categories/errors";
import { CATEGORY_NAME_MAX } from "@/modules/categories/label";

import messagesEn from "../../../messages/en.json";
import messages from "../../../messages/fr.json";
import { CategoryManager } from "./CategoryManager";
import {
  CATEGORY_ERROR_CODES,
  type CategoryActionOutcome,
  CATEGORY_NAME_LIMIT,
} from "./use-category-messages";

const CATEGORIES = [
  { id: "c-tech", label: "Tech", isOther: false },
  { id: "c-jardin", label: "Jardin", isOther: false },
  { id: "c-other", label: "Autre", isOther: true },
];

type Save = (input: {
  id?: string;
  name: string;
}) => Promise<CategoryActionOutcome>;
type Remove = (categoryId: string) => Promise<CategoryActionOutcome>;

function setup(
  over: {
    save?: Mock<Save>;
    remove?: Mock<Remove>;
    itemCounts?: Record<string, number>;
    locale?: "fr" | "en";
  } = {},
) {
  const save = over.save ?? vi.fn<Save>(async () => ({ ok: true }));
  const remove = over.remove ?? vi.fn<Remove>(async () => ({ ok: true }));
  const locale = over.locale ?? "fr";
  render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "fr" ? messages : messagesEn}
    >
      <CategoryManager
        kind="wishlist"
        categories={CATEGORIES}
        itemCounts={over.itemCounts}
        save={save}
        remove={remove}
      />
    </NextIntlClientProvider>,
  );
  return { save, remove };
}

const m = messages.categories.manager;
const open = () =>
  fireEvent.click(screen.getByRole("button", { name: m.open }));
const dialog = () => screen.getByRole("dialog");

describe("CategoryManager", () => {
  it("crée une catégorie", async () => {
    const { save } = setup();
    open();

    fireEvent.change(within(dialog()).getByLabelText(m.newLabel), {
      target: { value: "  Jeux " },
    });
    await act(async () => {
      fireEvent.click(within(dialog()).getByRole("button", { name: m.add }));
    });

    expect(save).toHaveBeenCalledWith({ name: "Jeux" });
  });

  it("renomme une catégorie par un champ en ligne", async () => {
    const { save } = setup();
    open();

    fireEvent.click(
      within(dialog()).getByRole("button", {
        name: m.rename.replace("{name}", "Tech"),
      }),
    );
    const field = within(dialog()).getByLabelText(
      m.renameField.replace("{name}", "Tech"),
    );
    fireEvent.change(field, { target: { value: "Électronique" } });
    await act(async () => {
      fireEvent.submit(field.closest("form")!);
    });

    expect(save).toHaveBeenCalledWith({ id: "c-tech", name: "Électronique" });
  });

  it("un renommage inchangé n'appelle rien", async () => {
    const { save } = setup();
    open();
    fireEvent.click(
      within(dialog()).getByRole("button", {
        name: m.rename.replace("{name}", "Tech"),
      }),
    );

    await act(async () => {
      fireEvent.submit(
        within(dialog())
          .getByLabelText(m.renameField.replace("{name}", "Tech"))
          .closest("form")!,
      );
    });

    expect(save).not.toHaveBeenCalled();
  });

  it("supprimer demande confirmation, annonce le nombre d'envies reclassées en Autre, puis supprime", async () => {
    const { remove } = setup({ itemCounts: { "c-jardin": 3 } });
    open();

    fireEvent.click(
      within(dialog()).getByRole("button", {
        name: m.remove.replace("{name}", "Jardin"),
      }),
    );

    expect(remove).not.toHaveBeenCalled();
    expect(
      within(dialog()).getByText(/3 envies passeront en « Autre »/),
    ).toBeTruthy();
    expect(
      within(dialog())
        .getByRole("button", { name: m.removeConfirm })
        .className.includes("bg-destructive"),
    ).toBe(true);
    await act(async () => {
      fireEvent.click(
        within(dialog()).getByRole("button", { name: m.removeConfirm }),
      );
    });
    expect(remove).toHaveBeenCalledWith("c-jardin");
  });

  it("sans compte connu, la confirmation est générique", () => {
    setup();
    open();

    fireEvent.click(
      within(dialog()).getByRole("button", {
        name: m.remove.replace("{name}", "Jardin"),
      }),
    );

    expect(
      within(dialog()).getByText(
        m.removeConfirmGeneric.replace("{other}", "Autre"),
      ),
    ).toBeTruthy();
  });

  it("« Autre » n'a pas de bouton de suppression mais les autres en ont un", () => {
    setup();
    open();

    expect(
      within(dialog()).queryByRole("button", {
        name: m.remove.replace("{name}", "Autre"),
      }),
    ).toBeNull();
    expect(
      within(dialog()).getByRole("button", {
        name: m.remove.replace("{name}", "Tech"),
      }),
    ).toBeTruthy();
  });

  it("les libellés de base sont affichés tels que résolus par la page, dans la langue de l'interface", () => {
    setup({ locale: "en" });
    fireEvent.click(
      screen.getByRole("button", { name: messagesEn.categories.manager.open }),
    );

    expect(within(dialog()).getByText("Tech")).toBeTruthy();
    expect(within(dialog()).getByText("Autre")).toBeTruthy();
  });

  it("affiche l'erreur sans fermer le gestionnaire, saisie gardée", async () => {
    const save = vi.fn<Save>(async () => ({
      ok: false,
      code: "label_too_long",
    }));
    setup({ save });
    open();
    const field = within(dialog()).getByLabelText(m.newLabel);
    fireEvent.change(field, { target: { value: "Trop long" } });

    await act(async () => {
      fireEvent.click(within(dialog()).getByRole("button", { name: m.add }));
    });

    await waitFor(() =>
      expect(within(dialog()).getByRole("alert").textContent).toBe(
        messages.categories.errors.label_too_long,
      ),
    );
    expect((field as HTMLInputElement).value).toBe("Trop long");
  });

  it("une panne sans code affiche « Pas enregistré »", async () => {
    const remove = vi.fn<Remove>(async () => {
      throw new Error("réseau");
    });
    setup({ remove });
    open();
    fireEvent.click(
      within(dialog()).getByRole("button", {
        name: m.remove.replace("{name}", "Tech"),
      }),
    );

    await act(async () => {
      fireEvent.click(
        within(dialog()).getByRole("button", { name: m.removeConfirm }),
      );
    });

    await waitFor(() =>
      expect(within(dialog()).getByRole("alert").textContent).toBe(m.notSaved),
    );
  });

  it("n'ajoute aucun bouton d'ajout rond ni flottant : seul un contrôle texte « Catégories »", () => {
    setup();

    const buttons = screen.getAllByRole("button");

    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent).toBe(m.open);
    expect(buttons[0]!.className).not.toMatch(/fixed|rounded-full|absolute/);
    expect(buttons[0]!.className).toMatch(/min-h-11/);
  });
});

describe("listes recopiées côté client (zod interdit dans le bundle client)", () => {
  it("les codes d'erreur sont ceux du module et ont un message FR et EN", () => {
    expect([...CATEGORY_ERROR_CODES].sort()).toEqual(
      Object.keys(CATEGORIES_ERROR_MESSAGES).sort(),
    );
    for (const code of CATEGORY_ERROR_CODES) {
      expect(
        (messages.categories.errors as Record<string, string>)[code],
      ).toBeTruthy();
      expect(
        (messagesEn.categories.errors as Record<string, string>)[code],
      ).toBeTruthy();
    }
  });
  it("la longueur maximale est celle du module", () => {
    expect(CATEGORY_NAME_LIMIT).toBe(CATEGORY_NAME_MAX);
  });
});
