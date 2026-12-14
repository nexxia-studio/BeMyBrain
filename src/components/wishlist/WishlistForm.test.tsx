import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messagesEn from "../../../messages/en.json";
import messages from "../../../messages/fr.json";

import { WishlistForm, type WishlistFormProps } from "./WishlistForm";

const LINK = "https://boutique.example.test/produit/casque";
const IMAGE = "https://images.example.test/casque.jpg";
const CATEGORIES = [
  { id: "c-tech", label: "Tech", key: "tech", isOther: false },
  { id: "c-home", label: "Maison", key: "home", isOther: false },
  { id: "c-perso", label: "Perso", key: null, isOther: false },
  { id: "c-other", label: "Autre", key: "other", isOther: true },
];

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function setup(over: Partial<WishlistFormProps> = {}) {
  const previewLink = vi.fn(
    async (): Promise<{
      ok: boolean;
      title?: string | null;
      imageUrl?: string | null;
    }> => ({ ok: true, title: "Casque Pro", imageUrl: IMAGE }),
  );
  const onSubmit = vi.fn(async (): Promise<string | null> => null);
  const props = {
    mode: "add",
    categories: CATEGORIES,
    previewLink,
    onSubmit,
    ...over,
  } as WishlistFormProps;
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <WishlistForm {...props} />
    </NextIntlClientProvider>,
  );
  return { previewLink, onSubmit };
}

const link = () => screen.getByLabelText("Lien du produit") as HTMLInputElement;
const title = () => screen.getByLabelText("Titre") as HTMLInputElement;
const price = () => screen.getByLabelText("Prix (€)") as HTMLInputElement;
const category = () => screen.getByLabelText("Catégorie") as HTMLSelectElement;

function pasteLink(value: string) {
  fireEvent.paste(link(), { clipboardData: { getData: () => value } });
  fireEvent.change(link(), { target: { value } });
}

afterEach(() => vi.clearAllMocks());

describe("WishlistForm : aperçu du lien", () => {
  it("le lien collé lance l'aperçu et pré-remplit le titre vide, avec l'image", async () => {
    const { previewLink } = setup();
    pasteLink(LINK);
    await waitFor(() => expect(title().value).toBe("Casque Pro"));
    expect(previewLink).toHaveBeenCalledWith(LINK);
    expect(document.querySelector(`img[src="${IMAGE}"]`)).not.toBeNull();
  });

  it("le titre saisi n'est jamais écrasé, même si l'aperçu arrive après la frappe", async () => {
    const d = deferred<{ ok: true; title: string; imageUrl: string }>();
    const preview = vi.fn(() => d.promise);
    setup({
      previewLink: preview as unknown as WishlistFormProps["previewLink"],
    });
    pasteLink(LINK);
    fireEvent.change(title(), { target: { value: "Mon titre" } });
    await waitFor(() => expect(preview).toHaveBeenCalled());
    await act(async () =>
      d.resolve({ ok: true, title: "Casque Pro", imageUrl: IMAGE }),
    );
    expect(title().value).toBe("Mon titre");
    // L'image, elle, s'affiche : seul le titre est protégé.
    expect(document.querySelector(`img[src="${IMAGE}"]`)).not.toBeNull();
  });

  it("un titre déjà saisi avant le collage reste tel quel", async () => {
    const { previewLink } = setup();
    fireEvent.change(title(), { target: { value: "Déjà là" } });
    pasteLink(LINK);
    await waitFor(() => expect(previewLink).toHaveBeenCalled());
    expect(title().value).toBe("Déjà là");
  });

  it("l'échec de l'aperçu laisse le formulaire utilisable, sans erreur bloquante", async () => {
    const { previewLink, onSubmit } = setup({
      previewLink: vi.fn(async () => ({
        ok: false,
      })) as unknown as WishlistFormProps["previewLink"],
    });
    pasteLink(LINK);
    await waitFor(() =>
      expect(screen.queryByText("Aperçu du lien…")).toBeNull(),
    );
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(title(), { target: { value: "À la main" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    void previewLink;
  });

  it("une action d'aperçu qui lève laisse aussi le formulaire utilisable", async () => {
    setup({
      previewLink: vi.fn(async () => {
        throw new Error("réseau");
      }),
    });
    pasteLink(LINK);
    await waitFor(() =>
      expect(screen.queryByText("Aperçu du lien…")).toBeNull(),
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(title().readOnly).toBe(false);
  });

  it("un lien déjà aperçu n'est pas redemandé à la sortie du champ", async () => {
    const { previewLink } = setup();
    pasteLink(LINK);
    await waitFor(() => expect(title().value).toBe("Casque Pro"));
    fireEvent.blur(link());
    expect(previewLink).toHaveBeenCalledTimes(1);
  });

  it("vider le lien retire l'image d'aperçu déjà affichée, et le même lien recollé est redemandé", async () => {
    const { previewLink } = setup();
    pasteLink(LINK);
    await waitFor(() =>
      expect(document.querySelector(`img[src="${IMAGE}"]`)).not.toBeNull(),
    );

    fireEvent.change(link(), { target: { value: "" } });

    expect(document.querySelector(`img[src="${IMAGE}"]`)).toBeNull();
    pasteLink(LINK);
    await waitFor(() => expect(previewLink).toHaveBeenCalledTimes(2));
  });

  it("le formulaire est en noValidate : les erreurs viennent de nos messages, pas de la bulle du navigateur", () => {
    setup();

    expect(
      document
        .querySelector("form[data-wishlist-form]")
        ?.hasAttribute("novalidate"),
    ).toBe(true);
  });

  it("un lien tapé à la main est aperçu à la sortie du champ", async () => {
    const { previewLink } = setup();
    fireEvent.change(link(), { target: { value: LINK } });
    fireEvent.blur(link());
    await waitFor(() => expect(previewLink).toHaveBeenCalledWith(LINK));
  });

  it("n'apercoit pas un texte qui n'est pas un lien https", () => {
    const { previewLink } = setup();
    fireEvent.change(link(), { target: { value: "pas un lien" } });
    fireEvent.blur(link());
    expect(previewLink).not.toHaveBeenCalled();
  });
});

describe("WishlistForm : envoi", () => {
  it("envoie titre, lien, prix saisi en euros, priorité et catégorie, puis se vide", async () => {
    const { onSubmit } = setup();
    fireEvent.change(title(), { target: { value: "Casque" } });
    fireEvent.change(link(), { target: { value: LINK } });
    fireEvent.change(price(), { target: { value: "19,90" } });
    fireEvent.click(screen.getByRole("radio", { name: "Haute" }));
    fireEvent.change(category(), { target: { value: "c-tech" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        title: "Casque",
        url: LINK,
        price: "19,90",
        priority: "high",
        categoryId: "c-tech",
      }),
    );
    await waitFor(() => expect(title().value).toBe(""));
    expect(link().value).toBe("");
    expect(price().value).toBe("");
    // Priorité et catégorie reviennent à leur valeur de départ.
    expect(
      (screen.getByRole("radio", { name: "Moyenne" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(category().value).toBe("c-other");
  });

  it("par défaut : priorité moyenne et catégorie « Autre »", () => {
    setup();
    expect(
      (screen.getByRole("radio", { name: "Moyenne" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(category().value).toBe("c-other");
  });

  it("refus du serveur : le message s'affiche et la saisie est gardée", async () => {
    const { onSubmit } = setup({
      onSubmit: vi.fn(async () => "Le titre est limité à 120 caractères."),
    });
    fireEvent.change(title(), { target: { value: "Casque" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Le titre est limité à 120 caractères.",
    );
    expect(title().value).toBe("Casque");
    void onSubmit;
  });

  it("ne part pas sans titre ni lien", () => {
    const { onSubmit } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("un lien sans titre part quand même (le serveur prend le titre de l'aperçu)", async () => {
    const { onSubmit } = setup({
      previewLink: vi.fn(async () => ({
        ok: false,
      })) as unknown as WishlistFormProps["previewLink"],
    });
    fireEvent.change(link(), { target: { value: LINK } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ title: "", url: LINK }),
      ),
    );
  });

  it("un champ lecture seule pendant l'envoi, jamais désactivé (focus gardé)", async () => {
    const d = deferred<string | null>();
    setup({ onSubmit: vi.fn(() => d.promise) });
    fireEvent.change(title(), { target: { value: "Casque" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() => expect(title().readOnly).toBe(true));
    expect(title().disabled).toBe(false);
    await act(async () => d.resolve(null));
    await waitFor(() => expect(title().readOnly).toBe(false));
  });

  it("aucun bouton d'ajout flottant ou rond : un seul bouton « Ajouter », dans le formulaire", () => {
    setup();
    const add = screen.getByRole("button", { name: "Ajouter" });
    expect(add.closest("form")).not.toBeNull();
    expect(add.className).not.toMatch(/\bfixed\b|rounded-full/);
    expect(document.querySelector(".fixed")).toBeNull();
    expect(screen.queryAllByRole("button")).toHaveLength(1);
  });
});

describe("WishlistForm : modification", () => {
  it("reprend les valeurs du souhait, envoie une modification et ferme par Annuler", async () => {
    const onCancel = vi.fn();
    const { onSubmit } = setup({
      mode: "edit",
      initial: {
        title: "Casque",
        url: LINK,
        price: "19,90",
        priority: "someday",
        categoryId: "c-home",
      },
      onCancel,
    });
    expect(title().value).toBe("Casque");
    expect(price().value).toBe("19,90");
    expect(
      (screen.getByRole("radio", { name: "Un jour" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(category().value).toBe("c-home");
    fireEvent.change(price(), { target: { value: "" } });
    fireEvent.change(link(), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        title: "Casque",
        url: null,
        brand: null,
        price: null,
        priority: "someday",
        categoryId: "c-home",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(onCancel).toHaveBeenCalled();
  });
});

const AIRPODS = {
  ok: true,
  title: "AirPods Pro 2",
  priceCents: 57900,
  brand: "Apple",
  categoryKey: "tech",
  imageUrl: null,
};
const brand = () => screen.getByLabelText("Marque") as HTMLInputElement;
function withPreview(result: object = AIRPODS, over = {}) {
  return setup({
    previewLink: vi.fn(
      async () => result,
    ) as unknown as WishlistFormProps["previewLink"],
    ...over,
  });
}

describe("WishlistForm : pré-remplissage et marque", () => {
  it("l'aperçu remplit titre, prix (fr), marque et catégorie", async () => {
    withPreview();
    pasteLink(LINK);
    await waitFor(() => expect(title().value).toBe("AirPods Pro 2"));
    expect(price().value).toBe("579,00");
    expect(brand().value).toBe("Apple");
    expect(category().value).toBe("c-tech");
    expect(brand().maxLength).toBe(60);
  });

  it("titre, prix et marque saisis ne sont pas écrasés", async () => {
    withPreview();
    fireEvent.change(title(), { target: { value: "Mes écouteurs" } });
    fireEvent.change(price(), { target: { value: "5" } });
    fireEvent.change(brand(), { target: { value: "Moi" } });
    pasteLink(LINK);
    await waitFor(() => expect(category().value).toBe("c-tech"));
    expect(title().value).toBe("Mes écouteurs");
    expect(price().value).toBe("5");
    expect(brand().value).toBe("Moi");
  });

  it("une catégorie changée à la main n'est pas écrasée, même en revenant sur « Autre »", async () => {
    withPreview();
    fireEvent.change(category(), { target: { value: "c-home" } });
    fireEvent.change(category(), { target: { value: "c-other" } });
    pasteLink(LINK);
    await waitFor(() => expect(title().value).toBe("AirPods Pro 2"));
    expect(category().value).toBe("c-other");
  });

  it("une clé sans option reste sur « Autre »", async () => {
    withPreview({ ...AIRPODS, categoryKey: "garden" });
    pasteLink(LINK);
    await waitFor(() => expect(title().value).toBe("AirPods Pro 2"));
    expect(category().value).toBe("c-other");
  });

  it("l'ajout envoie la marque (omise si vide) avec fillFromPreview: false après un aperçu abouti", async () => {
    const { onSubmit } = withPreview();
    pasteLink(LINK);
    await waitFor(() => expect(brand().value).toBe("Apple"));
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ title: "AirPods Pro 2", brand: "Apple" }),
        { fillFromPreview: false },
      ),
    );
    // Reset : marque vidée, catégorie touchée remise à zéro.
    await waitFor(() => expect(brand().value).toBe(""));
  });

  it("après un ajout, un nouveau lien remplit de nouveau la catégorie", async () => {
    withPreview();
    pasteLink(LINK);
    await waitFor(() => expect(category().value).toBe("c-tech"));
    fireEvent.change(category(), { target: { value: "c-home" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() => expect(category().value).toBe("c-other"));
    pasteLink(LINK + "-2");
    await waitFor(() => expect(category().value).toBe("c-tech"));
  });

  it("lien modifié après un aperçu abouti : l'ajout part sans option", async () => {
    const { onSubmit } = withPreview();
    pasteLink(LINK);
    await waitFor(() => expect(brand().value).toBe("Apple"));
    fireEvent.change(link(), { target: { value: LINK + "-autre" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const calls = onSubmit.mock.calls as unknown as unknown[][];
    expect(calls[0]).toHaveLength(1);
  });

  it("sans aperçu abouti : pas d'option, marque vide omise", async () => {
    const { onSubmit } = setup();
    fireEvent.change(title(), { target: { value: "Casque" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const calls = onSubmit.mock.calls as unknown as unknown[][];
    expect(calls[0]).toHaveLength(1);
    expect(calls[0][0]).not.toHaveProperty("brand");
  });

  it("la modification envoie la marque, ou null si vidée", async () => {
    const { onSubmit } = setup({
      mode: "edit",
      initial: { title: "Casque", brand: "Sony", categoryId: "c-home" },
    });
    expect(brand().value).toBe("Sony");
    fireEvent.change(brand(), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ brand: null }),
      ),
    );
  });
});

describe("WishlistForm : langue", () => {
  it("les libellés suivent la langue (en)", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messagesEn}>
        <WishlistForm
          mode="add"
          categories={CATEGORIES}
          previewLink={vi.fn()}
          onSubmit={vi.fn()}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByLabelText("Product link")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "High" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add" })).toBeTruthy();
  });
});
