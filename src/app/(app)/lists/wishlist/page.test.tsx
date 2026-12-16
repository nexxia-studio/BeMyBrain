import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../../../messages/fr.json";

const requireSessionWithToken = vi.hoisted(() => vi.fn());
const bootstrapListCategories = vi.hoisted(() => vi.fn());
const loadWishlist = vi.hoisted(() => vi.fn());
const listProps = vi.hoisted(() => vi.fn());
const headerProps = vi.hoisted(() => vi.fn());
const order = vi.hoisted(() => [] as string[]);

vi.mock("@/lib/session", () => ({ requireSessionWithToken }));
vi.mock("@/modules/categories/load", () => ({ bootstrapListCategories }));
vi.mock("@/modules/wishlist/load", () => ({ loadWishlist }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "wishlist" | "categories") =>
    createTranslator({ locale: "fr", messages, namespace }),
}));
vi.mock("@/components/shell/PageHeader", () => ({
  PageHeader: (props: { title: string }) => {
    headerProps(props);
    return <h1>{props.title}</h1>;
  },
}));
vi.mock("@/components/wishlist/WishlistList", () => ({
  WishlistList: (props: unknown) => {
    listProps(props);
    return <div data-testid="wishlist-list" />;
  },
}));

import WishlistPage from "./page";

const SESSION = { workspaceId: "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b" };

afterEach(() => {
  vi.clearAllMocks();
  order.length = 0;
});

describe("page /lists/wishlist", () => {
  it("pose le jeu de base AVANT de lire, avec le jeton et le workspace de la session", async () => {
    requireSessionWithToken.mockResolvedValue({
      session: SESSION,
      token: "jeton",
    });
    bootstrapListCategories.mockImplementation(async () => {
      order.push("bootstrap");
    });
    loadWishlist.mockImplementation(async () => {
      order.push("load");
      return { open: [], purchased: [], categories: [] };
    });

    render(await WishlistPage());

    expect(bootstrapListCategories).toHaveBeenCalledWith(
      "jeton",
      SESSION.workspaceId,
      "wishlist",
    );
    expect(loadWishlist).toHaveBeenCalledWith("jeton", SESSION.workspaceId);
    expect(order).toEqual(["bootstrap", "load"]);
    expect(screen.getByRole("heading", { name: "Wishlist" })).toBeTruthy();
    expect(headerProps).toHaveBeenCalledWith(
      expect.objectContaining({ contextFilter: false }),
    );
  });

  it("traduit les catégories de base, garde le nom d'une catégorie renommée, repère « Autre »", async () => {
    requireSessionWithToken.mockResolvedValue({
      session: SESSION,
      token: "jeton",
    });
    bootstrapListCategories.mockResolvedValue(undefined);
    const open = [{ id: "i1" }];
    loadWishlist.mockResolvedValue({
      open,
      purchased: [],
      categories: [
        { id: "c1", kind: "wishlist", key: "tech", name: null, position: 0 },
        {
          id: "c2",
          kind: "wishlist",
          key: "home",
          name: "Chez moi",
          position: 1,
        },
        { id: "c3", kind: "wishlist", key: null, name: "Jardin", position: 2 },
        { id: "c4", kind: "wishlist", key: "other", name: null, position: 3 },
      ],
    });

    render(await WishlistPage());

    expect(listProps).toHaveBeenCalledWith({
      open,
      purchased: [],
      categories: [
        { id: "c1", label: "Tech", key: "tech", isOther: false },
        { id: "c2", label: "Chez moi", key: "home", isOther: false },
        { id: "c3", label: "Jardin", key: null, isOther: false },
        { id: "c4", label: "Autre", key: "other", isOther: true },
      ],
    });
  });

  it("ne lit ni n'écrit rien si la session est refusée", async () => {
    requireSessionWithToken.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(WishlistPage()).rejects.toThrow("NEXT_REDIRECT");

    expect(bootstrapListCategories).not.toHaveBeenCalled();
    expect(loadWishlist).not.toHaveBeenCalled();
  });
});
