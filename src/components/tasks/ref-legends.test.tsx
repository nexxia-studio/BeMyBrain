import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import fr from "../../../messages/fr.json";
import { CategoryLegend } from "./CategoryLegend";
import { ClientLegend } from "./ClientLegend";

const NAME = "Association des commerçants indépendants du centre de Liège";

/** La légende tronquée contient son texte `sr-only`, absolu : sans ancêtre positionné, il échappe au rognage. */
function expectClipped(label: string) {
  const legend = screen.getByText(`${label} ${NAME}`).parentElement!;

  expect(legend.classList.contains("truncate")).toBe(true);
  expect(legend.classList.contains("relative")).toBe(true);
}

describe("légendes Client et Catégorie : un nom long n'élargit pas la page", () => {
  it("le libellé accessible du client reste dans la légende positionnée", () => {
    render(
      <NextIntlClientProvider locale="fr" messages={fr}>
        <ClientLegend
          client={{ id: "c1", name: NAME, parentName: null, archived: false }}
        />
      </NextIntlClientProvider>,
    );

    expectClipped(fr.tasks.list.client);
  });

  it("le libellé accessible de la catégorie reste dans la légende positionnée", () => {
    render(
      <NextIntlClientProvider locale="fr" messages={fr}>
        <CategoryLegend category={{ id: "k1", name: NAME, archived: false }} />
      </NextIntlClientProvider>,
    );

    expectClipped(fr.tasks.list.category);
  });
});
