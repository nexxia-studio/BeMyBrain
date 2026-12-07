import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

// Consigne de placement passée à Base UI (la géométrie n'existe pas en jsdom, voir ChoiceChip.test.tsx).
const positionerProps = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock("@base-ui/react/popover", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@base-ui/react/popover")>();
  const { createElement } = await import("react");
  const Original = actual.Popover.Positioner;
  function Positioner(props: Record<string, unknown>) {
    positionerProps.push(props);
    return createElement(Original, props);
  }
  return { ...actual, Popover: { ...actual.Popover, Positioner } };
});

import messages from "../../../messages/fr.json";
import { chipPositionerProps } from "./chip-styles";
import { type ProSpace, ClientChip } from "./ClientChip";
import type { ClientOption } from "./quick-add-refs";

const NEXXIA: ProSpace = { id: "n", name: "Nexxia" };
const TRUSTUP: ProSpace = { id: "t", name: "Trustup" };
const client = (
  id: string,
  name: string,
  space: ProSpace,
  parent: ClientOption | null = null,
): ClientOption => ({
  id,
  name,
  contextId: space.id,
  context: space.name,
  parentId: parent?.id ?? null,
  parentName: parent?.name ?? null,
});
const HELO = client("h", "HElo Cosmetics", NEXXIA);
const GEMOLOGY = client("g", "Gemology", NEXXIA, HELO);
const OUATE = client("o", "Ouate", TRUSTUP);

function renderChip(
  props: Partial<React.ComponentProps<typeof ClientChip>> = {},
) {
  const onChange = vi.fn();
  render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <ClientChip
        value={null}
        onChange={onChange}
        disabled={false}
        emptyLabel="label"
        loadClients={async () => ({
          clients: [HELO, GEMOLOGY, OUATE],
          recentIds: ["o"],
        })}
        createClient={vi.fn()}
        proSpaces={[NEXXIA, TRUSTUP]}
        spaceId={null}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return { onChange };
}

async function open() {
  fireEvent.click(screen.getByRole("button", { name: /^Client :/ }));
  const search = await screen.findByRole("searchbox");
  await screen.findByRole("button", { name: "Aucun" });
  return search;
}

describe("pastille Client", () => {
  it("menu ancré comme les autres pastilles (au-dessus du tiroir, mêmes marges)", async () => {
    renderChip();
    await open();
    expect(positionerProps.at(-1)).toMatchObject(chipPositionerProps);
  });

  it("récents en tête, puis clients groupés par espace, marque en retrait sous son parent", async () => {
    renderChip();
    await open();

    expect(screen.getByText("Récents")).toBeTruthy();
    expect(screen.getByText("Nexxia")).toBeTruthy();
    expect(screen.getByText("Trustup")).toBeTruthy();
    const brand = screen.getByRole("button", { name: "Gemology" });
    expect(brand.className).toContain("pl-8");
    expect(
      screen.getByRole("button", { name: "HElo Cosmetics" }).className,
    ).not.toContain("pl-8");
  });

  it("« helocosm » trouve HElo Cosmetics (forme compacte) ; une marque s'affiche avec son parent", async () => {
    renderChip();
    const search = await open();

    fireEvent.change(search, { target: { value: "helocosm" } });
    expect(screen.getByRole("button", { name: "HElo Cosmetics" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Ouate/ })).toBeNull();

    fireEvent.change(search, { target: { value: "gemo" } });
    expect(
      screen.getByRole("button", { name: /^Gemology · HElo Cosmetics/ }),
    ).toBeTruthy();
  });

  it("une marque et son parent tiennent sur une ligne tronquée, nom complet en title, 44 px partout", async () => {
    renderChip();
    const search = await open();
    fireEvent.change(search, { target: { value: "gemo" } });

    const row = screen.getByRole("button", {
      name: /^Gemology · HElo Cosmetics/,
    });
    expect(row.getAttribute("title")).toBe("Gemology · HElo Cosmetics");
    expect(row.querySelector("span.truncate")).not.toBeNull();
    expect(row.classList.contains("min-h-11")).toBe(true);
  });

  it("les lignes de la section Récents ont aussi 44 px minimum et un nom tronqué", async () => {
    renderChip();
    await open();

    const recent = screen.getAllByRole("button", { name: "Ouate" })[0]!;
    expect(recent.classList.contains("min-h-11")).toBe(true);
    expect(recent.getAttribute("title")).toBe("Ouate");
    expect(recent.querySelector("span.truncate")).not.toBeNull();
  });

  it("« Gérer les clients » en bas du menu mène aux Réglages", async () => {
    renderChip();
    await open();

    expect(
      screen
        .getByRole("link", { name: "Gérer les clients" })
        .getAttribute("href"),
    ).toBe("/settings/clients");
  });

  it("« Aucun » retire le client", async () => {
    const { onChange } = renderChip({ value: GEMOLOGY });
    await open();

    fireEvent.click(screen.getByRole("button", { name: "Aucun" }));

    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("nom exact existant : pas de « Créer »", async () => {
    renderChip();
    const search = await open();

    fireEvent.change(search, { target: { value: "ouate" } });

    expect(screen.queryByRole("button", { name: /^Créer/ })).toBeNull();
  });

  it("le client créé prend l'espace de la tâche s'il est Pro", async () => {
    const createClient = vi.fn(async (name: string, space: ProSpace) => ({
      ok: true as const,
      option: client("x", name, space),
    }));
    const { onChange } = renderChip({ createClient, spaceId: TRUSTUP.id });
    const search = await open();
    fireEvent.change(search, { target: { value: "Zeta" } });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^Créer le client « Zeta » dans Trustup/,
      }),
    );

    await vi.waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(createClient).toHaveBeenCalledWith("Zeta", TRUSTUP);
  });

  it("création refusée : message du code (clients.errors), rien n'est choisi", async () => {
    const createClient = vi.fn(async () => ({
      ok: false as const,
      code: "client_name_taken",
    }));
    const { onChange } = renderChip({ createClient });
    const search = await open();
    fireEvent.change(search, { target: { value: "Zeta" } });

    fireEvent.click(screen.getByRole("button", { name: /^Créer le client/ }));

    const popupEl = search.closest("[role='dialog']") as HTMLElement;
    await within(popupEl).findByText(messages.clients.errors.client_name_taken);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("lecture en échec : message, la création reste possible", async () => {
    renderChip({ loadClients: async () => null });
    fireEvent.click(screen.getByRole("button", { name: /^Client :/ }));
    const search = await screen.findByRole("searchbox");
    await screen.findByText(/Clients non chargés/);

    fireEvent.change(search, { target: { value: "Zeta" } });

    expect(
      screen.getByRole("button", { name: /^Créer le client/ }),
    ).toBeTruthy();
  });
});
