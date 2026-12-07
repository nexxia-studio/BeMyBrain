import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../../../messages/fr.json";

const requireSessionWithToken = vi.hoisted(() => vi.fn());
const loadCategoriesScreen = vi.hoisted(() => vi.fn());
const listProps = vi.hoisted(() => vi.fn());
const headerProps = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({ requireSessionWithToken }));
vi.mock("@/modules/tasks/categories-load", () => ({ loadCategoriesScreen }));
vi.mock("./actions", () => ({
  saveCategory: vi.fn(),
  moveCategory: vi.fn(),
  archiveCategory: vi.fn(),
  unarchiveCategory: vi.fn(),
  createStarterCategories: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "taskCategories") =>
    createTranslator({ locale: "fr", messages, namespace }),
}));
vi.mock("@/components/shell/PageHeader", () => ({
  PageHeader: (props: { title: string }) => {
    headerProps(props);
    return <h1>{props.title}</h1>;
  },
}));
vi.mock("@/components/clients/CategoryList", () => ({
  CategoryList: (props: unknown) => {
    listProps(props);
    return <div data-testid="category-list" />;
  },
}));

import CategoriesPage from "./page";

const SESSION = { workspaceId: "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b" };

afterEach(() => vi.clearAllMocks());

describe("page /settings/categories", () => {
  it("lit avec le jeton et le workspace de la session et passe les cinq actions à la liste", async () => {
    requireSessionWithToken.mockResolvedValue({
      session: SESSION,
      token: "jeton",
    });
    const spaces = [{ id: "s1", name: "Nexxia", categories: [] }];
    loadCategoriesScreen.mockResolvedValue(spaces);

    render(await CategoriesPage());

    expect(loadCategoriesScreen).toHaveBeenCalledWith(
      "jeton",
      SESSION.workspaceId,
    );
    expect(screen.getByRole("heading", { name: "Catégories" })).toBeTruthy();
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
      "createStarter",
      "move",
      "save",
      "unarchive",
    ]);
  });

  it("ne lit rien sans session", async () => {
    requireSessionWithToken.mockRejectedValue(new Error("REDIRECT:/login"));

    await expect(CategoriesPage()).rejects.toThrow("REDIRECT:/login");
    expect(loadCategoriesScreen).not.toHaveBeenCalled();
  });
});
