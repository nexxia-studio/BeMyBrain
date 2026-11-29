import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../../../messages/fr.json";

const requireSessionWithToken = vi.hoisted(() => vi.fn());
const bootstrapListCategories = vi.hoisted(() => vi.fn());
const loadBucket = vi.hoisted(() => vi.fn());
const listProps = vi.hoisted(() => vi.fn());
const headerProps = vi.hoisted(() => vi.fn());
const order = vi.hoisted(() => [] as string[]);

vi.mock("@/lib/session", () => ({ requireSessionWithToken }));
vi.mock("@/modules/categories/load", () => ({ bootstrapListCategories }));
vi.mock("@/modules/bucket/load", () => ({ loadBucket }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "bucket" | "categories") =>
    createTranslator({ locale: "fr", messages, namespace }),
}));
vi.mock("@/components/shell/PageHeader", () => ({
  PageHeader: (props: { title: string }) => {
    headerProps(props);
    return <h1>{props.title}</h1>;
  },
}));
vi.mock("@/components/bucket/BucketList", () => ({
  BucketList: (props: unknown) => {
    listProps(props);
    return <div data-testid="bucket-list" />;
  },
}));

import BucketPage from "./page";

const SESSION = { workspaceId: "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b" };

afterEach(() => {
  vi.clearAllMocks();
  order.length = 0;
});

describe("page /lists/bucket", () => {
  it("pose le jeu de base AVANT de lire, avec le jeton et le workspace de la session", async () => {
    requireSessionWithToken.mockResolvedValue({
      session: SESSION,
      token: "jeton",
    });
    bootstrapListCategories.mockImplementation(async () => {
      order.push("bootstrap");
    });
    loadBucket.mockImplementation(async () => {
      order.push("load");
      return { open: [], done: [], categories: [] };
    });

    render(await BucketPage());

    expect(bootstrapListCategories).toHaveBeenCalledWith(
      "jeton",
      SESSION.workspaceId,
      "bucket",
    );
    expect(loadBucket).toHaveBeenCalledWith("jeton", SESSION.workspaceId);
    expect(order).toEqual(["bootstrap", "load"]);
    expect(screen.getByRole("heading", { name: "Bucket List" })).toBeTruthy();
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
    loadBucket.mockResolvedValue({
      open,
      done: [],
      categories: [
        { id: "c1", kind: "bucket", key: "travel", name: null, position: 0 },
        {
          id: "c2",
          kind: "bucket",
          key: "gastronomy",
          name: "Bonne table",
          position: 1,
        },
        { id: "c3", kind: "bucket", key: null, name: "Jardin", position: 2 },
        { id: "c4", kind: "bucket", key: "other", name: null, position: 3 },
      ],
    });

    render(await BucketPage());

    expect(listProps).toHaveBeenCalledWith({
      open,
      done: [],
      categories: [
        { id: "c1", label: "Voyages", isOther: false },
        { id: "c2", label: "Bonne table", isOther: false },
        { id: "c3", label: "Jardin", isOther: false },
        { id: "c4", label: "Autre", isOther: true },
      ],
    });
  });

  it("ne lit ni n'écrit rien si la session est refusée", async () => {
    requireSessionWithToken.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(BucketPage()).rejects.toThrow("NEXT_REDIRECT");

    expect(bootstrapListCategories).not.toHaveBeenCalled();
    expect(loadBucket).not.toHaveBeenCalled();
  });
});
