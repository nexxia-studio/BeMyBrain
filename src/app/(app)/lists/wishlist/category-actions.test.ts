// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// Vrai registre, vrai runWebAction et vraie validation zod : seuls la base (withUserDb) et les fonctions du
// module categories sont simulés.
const requireSessionWithToken = vi.hoisted(() => vi.fn());
const redirectIfRejectedToken = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());
const saveCategory = vi.hoisted(() => vi.fn());
const removeCategory = vi.hoisted(() => vi.fn());
const withUserDb = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({
  requireSessionWithToken,
  redirectIfRejectedToken,
}));
vi.mock("@/db/client", () => ({ withUserDb }));
vi.mock("next/cache", () => ({ refresh }));
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("@/modules/categories/mutations", () => ({
  saveCategory,
  removeCategory,
}));
vi.mock("@/modules/categories/queries", () => ({ listCategoriesOf: vi.fn() }));

import { CategoriesError } from "@/modules/categories/errors";

import * as actions from "./category-actions";

const SESSION = {
  userId: "dc42fa70-09a7-4038-a3bb-f61dda854910",
  workspaceId: "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b",
  workspaceName: "BeMyBrain",
};
const CATEGORY_ID = "3c6d1f0e-8a2b-4c5d-9e7f-0a1b2c3d4e5f";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  redirectIfRejectedToken.mockResolvedValue(undefined);
  requireSessionWithToken.mockResolvedValue({ session: SESSION, token: "jwt" });
  withUserDb.mockImplementation(
    async (_token: string, fn: (tx: unknown, id: unknown) => unknown) =>
      fn({ tx: true }, { userId: SESSION.userId }),
  );
  saveCategory.mockResolvedValue({ id: CATEGORY_ID });
  removeCategory.mockResolvedValue(undefined);
});

describe("saveWishlistCategory", () => {
  it("crée une catégorie : kind posé par l'action, workspace de la session, rien d'autre dans le retour", async () => {
    const out = await actions.saveWishlistCategory({ name: "Jardin" });

    expect(out).toEqual({ ok: true });
    expect(saveCategory).toHaveBeenCalledWith(
      SESSION.workspaceId,
      { name: "Jardin", kind: "wishlist" },
      expect.anything(),
    );
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("renomme avec un id", async () => {
    await actions.saveWishlistCategory({
      id: CATEGORY_ID,
      name: "Électronique",
    });

    expect(saveCategory.mock.calls[0]![1]).toEqual({
      id: CATEGORY_ID,
      name: "Électronique",
      kind: "wishlist",
    });
  });

  it("refuse un kind ou un champ inconnu glissé dans l'entrée", async () => {
    const out = await actions.saveWishlistCategory({
      name: "x",
      kind: "bucket",
    } as never);

    expect(out.ok).toBe(false);
    expect(saveCategory).not.toHaveBeenCalled();
  });

  it("un refus du module garde son code", async () => {
    saveCategory.mockRejectedValue(new CategoriesError("label_too_long"));

    expect(await actions.saveWishlistCategory({ name: "x" })).toEqual({
      ok: false,
      code: "label_too_long",
    });
  });

  it("aucune erreur brute n'est renvoyée ni journalisée (erreur du pilote : { ok: false } seul)", async () => {
    saveCategory.mockRejectedValue(
      Object.assign(
        new Error("password authentication failed host ep-secret"),
        {
          code: "28P01",
        },
      ),
    );

    const out = await actions.saveWishlistCategory({ name: "x" });

    expect(out).toEqual({ ok: false });
    const logged = JSON.stringify([
      vi.mocked(console.error).mock.calls,
      captureException.mock.calls.map((c) => String((c[0] as Error).message)),
    ]);
    expect(logged).not.toMatch(/ep-secret|password/);
  });

  it("relance les erreurs de contrôle de Next (redirect) au lieu de les avaler", async () => {
    const { redirect } = await import("next/navigation");
    saveCategory.mockImplementation(async () => redirect("/login"));

    await expect(actions.saveWishlistCategory({ name: "x" })).rejects.toThrow();
  });
});

describe("removeWishlistCategory", () => {
  it("supprime par le registre, kind posé par l'action", async () => {
    const out = await actions.removeWishlistCategory(CATEGORY_ID);

    expect(out).toEqual({ ok: true });
    expect(removeCategory).toHaveBeenCalledWith(
      SESSION.workspaceId,
      "wishlist",
      CATEGORY_ID,
      expect.anything(),
    );
  });

  it("« Autre » refusée : code other_protected", async () => {
    removeCategory.mockRejectedValue(new CategoriesError("other_protected"));

    expect(await actions.removeWishlistCategory(CATEGORY_ID)).toEqual({
      ok: false,
      code: "other_protected",
    });
  });

  it("un identifiant qui n'est pas un uuid est refusé avant la base", async () => {
    const out = await actions.removeWishlistCategory("pas-un-uuid");

    expect(out.ok).toBe(false);
    expect(removeCategory).not.toHaveBeenCalled();
  });
});
