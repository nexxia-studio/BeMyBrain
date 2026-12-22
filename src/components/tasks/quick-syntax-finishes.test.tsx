import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import fr from "../../../messages/fr.json";
import { chipItemClass } from "./chip-styles";
import { CreateStep } from "./QuickSyntaxMenu";

// jsdom ne calcule aucune géométrie : ces finitions se verrouillent par les classes.

const noop = vi.fn();

describe("finitions de la saisie rapide", () => {
  it("l'étape de création laisse la place à l'anneau de sélection, que le défilement rognerait", () => {
    render(
      <NextIntlClientProvider locale="fr" messages={fr}>
        <CreateStep
          disabled={false}
          step={{
            isClient: false,
            title: "Créer la catégorie « Audit »",
            spaces: [{ id: "s1", name: "Nexxia" }],
            spaceId: "s1",
            parents: [],
            parentId: null,
            onSpace: noop,
            onParent: noop,
            onConfirm: noop,
            onCancel: noop,
          }}
        />
      </NextIntlClientProvider>,
    );

    const scroller = screen.getByRole("button", {
      name: "Nexxia",
    }).parentElement!;

    expect(scroller.classList.contains("overflow-y-auto")).toBe(true);
    expect(scroller.classList.contains("p-1")).toBe(true);
  });

  it("une option sur deux lignes ne touche pas son contour", () => {
    expect(chipItemClass.split(" ")).toContain("py-2");
  });
});
