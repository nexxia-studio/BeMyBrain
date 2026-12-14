import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../../../messages/fr.json";

const requireSessionWithToken = vi.hoisted(() => vi.fn());
const loadClientsScreen = vi.hoisted(() => vi.fn());
const listProps = vi.hoisted(() => vi.fn());
const headerProps = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({ requireSessionWithToken }));
vi.mock("@/modules/clients/load", () => ({ loadClientsScreen }));
vi.mock("./actions", () => ({
  createClient: vi.fn(),
  updateClient: vi.fn(),
  archiveClient: vi.fn(),
  unarchiveClient: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "clients") =>
    createTranslator({ locale: "fr", messages, namespace }),
}));
vi.mock("@/components/shell/PageHeader", () => ({
  PageHeader: (props: { title: string }) => {
    headerProps(props);
    return <h1>{props.title}</h1>;
  },
}));
vi.mock("@/components/clients/ClientList", () => ({
  ClientList: (props: unknown) => {
    listProps(props);
    return <div data-testid="client-list" />;
  },
}));

import ClientsPage from "./page";

const SESSION = { workspaceId: "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b" };

afterEach(() => vi.clearAllMocks());

describe("page /settings/clients", () => {
  it("lit avec le jeton et le workspace de la session et passe les quatre actions à la liste", async () => {
    requireSessionWithToken.mockResolvedValue({
      session: SESSION,
      token: "jeton",
    });
    const spaces = [{ id: "s1", name: "Nexxia", clients: [] }];
    loadClientsScreen.mockResolvedValue(spaces);

    render(await ClientsPage());

    expect(loadClientsScreen).toHaveBeenCalledWith(
      "jeton",
      SESSION.workspaceId,
    );
    expect(screen.getByRole("heading", { name: "Clients" })).toBeTruthy();
    expect(headerProps).toHaveBeenCalledWith(
      expect.objectContaining({ contextFilter: false }),
    );
    const props = listProps.mock.calls[0]![0] as {
      spaces: unknown;
      actions: Record<string, unknown>;
    };
    expect(props.spaces).toBe(spaces);
    expect(Object.keys(props.actions).sort()).toEqual([
      "archive",
      "create",
      "unarchive",
      "update",
    ]);
  });

  it("ne lit rien sans session", async () => {
    requireSessionWithToken.mockRejectedValue(new Error("REDIRECT:/login"));

    await expect(ClientsPage()).rejects.toThrow("REDIRECT:/login");
    expect(loadClientsScreen).not.toHaveBeenCalled();
  });
});
