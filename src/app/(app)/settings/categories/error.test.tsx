import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../../../messages/fr.json";

const reportClientError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/sentry-client", () => ({ reportClientError }));

import CategoriesError from "./error";

function renderError(error: Error & { digest?: string }, retry = vi.fn()) {
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <CategoriesError error={error} retry={retry} />
    </NextIntlClientProvider>,
  );
  return retry;
}

beforeEach(() => reportClientError.mockClear());

describe("erreur de Réglages > Catégories", () => {
  it("affiche un texte fixe traduit, jamais le message ni le digest", () => {
    renderError(
      Object.assign(new Error("panne vol en montgolfière"), { digest: "987" }),
    );

    expect(
      screen.getByRole("heading", {
        name: messages.taskCategories.error.title,
      }),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain("montgolfi");
    expect(document.body.textContent).not.toContain("987");
  });

  it("Réessayer appelle retry (pas reset) et l'erreur part chez Sentry", () => {
    const error = new Error("x");
    const retry = renderError(error);

    const button = screen.getByRole("button", {
      name: messages.taskCategories.error.retry,
    });
    fireEvent.click(button);

    expect(retry).toHaveBeenCalledOnce();
    expect(reportClientError).toHaveBeenCalledWith(error);
    expect(button.className).toContain("min-h-11");
  });
});
