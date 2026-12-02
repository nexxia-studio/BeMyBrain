import { render, screen } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "../../../../../messages/fr.json";

const pageHeaderProps = vi.hoisted(() => vi.fn());

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "taskCategories") =>
    createTranslator({ locale: "fr", messages, namespace }),
}));
vi.mock("@/components/shell/PageHeader", () => ({
  PageHeader: (props: { title: string }) => {
    pageHeaderProps(props);
    return <h1>{props.title}</h1>;
  },
}));

import CategoriesLoading from "./loading";

async function renderLoading() {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      {await CategoriesLoading()}
    </NextIntlClientProvider>,
  );
}

describe("chargement de Réglages > Catégories", () => {
  it("affiche le vrai titre, un statut et un givre masqué aux lecteurs d'écran", async () => {
    await renderLoading();

    expect(pageHeaderProps).toHaveBeenCalledWith({
      title: messages.taskCategories.title,
      contextFilter: false,
    });
    expect(screen.getByRole("status").textContent).toBe(
      messages.taskCategories.loading,
    );
    expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("true");
    const frost = screen.getByTestId("categories-frost");
    expect(frost.getAttribute("aria-hidden")).toBe("true");
    expect(frost.querySelectorAll(".frost").length).toBeGreaterThan(0);
  });
});
