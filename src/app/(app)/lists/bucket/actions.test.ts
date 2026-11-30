// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// Vrai registre, vrai runWebAction et vraie validation zod : seuls la base (withUserDb) et les fonctions du
// module bucket sont simulés.
const requireSessionWithToken = vi.hoisted(() => vi.fn());
const redirectIfRejectedToken = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());
const addItem = vi.hoisted(() => vi.fn());
const updateItem = vi.hoisted(() => vi.fn());
const setItemDone = vi.hoisted(() => vi.fn());
const removeItem = vi.hoisted(() => vi.fn());
const withUserDb = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({
  requireSessionWithToken,
  redirectIfRejectedToken,
}));
vi.mock("@/db/client", () => ({ withUserDb }));
vi.mock("next/cache", () => ({ refresh }));
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("@/modules/bucket/mutations", () => ({
  addItem,
  updateItem,
  setItemDone,
  removeItem,
}));
vi.mock("@/modules/bucket/queries", () => ({ listBucketItems: vi.fn() }));

import { BucketError } from "@/modules/bucket/errors";

import * as actions from "./actions";

const SESSION = {
  userId: "dc42fa70-09a7-4038-a3bb-f61dda854910",
  workspaceId: "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b",
  workspaceName: "BeMyBrain",
};
const ITEM_ID = "3c6d1f0e-8a2b-4c5d-9e7f-0a1b2c3d4e5f";
const CATEGORY_ID = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

const item = () => ({
  id: ITEM_ID,
  title: "Aurores",
  categoryId: CATEGORY_ID,
  dueOn: null,
  doneAt: null,
  createdAt: new Date(0),
});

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
  addItem.mockResolvedValue(item());
  updateItem.mockResolvedValue(item());
  setItemDone.mockResolvedValue(item());
  removeItem.mockResolvedValue(undefined);
});

describe("addBucketItem", () => {
  it("ajoute par le registre : workspace de la session, rien d'autre que { ok: true } dans le retour", async () => {
    const out = await actions.addBucketItem({
      title: "Aurores",
      categoryId: CATEGORY_ID,
      dueOn: "2030-03-12",
    });

    expect(out).toEqual({ ok: true });
    expect(addItem).toHaveBeenCalledWith(
      SESSION.workspaceId,
      { title: "Aurores", categoryId: CATEGORY_ID, dueOn: "2030-03-12" },
      { tx: true },
    );
    expect(withUserDb.mock.calls[0]![0]).toBe("jwt");
  });

  it("refuse un champ inconnu (workspaceId, kind, doneAt) avant toute écriture", async () => {
    for (const extra of [
      { workspaceId: "x" },
      { kind: "wishlist" },
      { doneAt: "2020-01-01" },
    ]) {
      const out = await actions.addBucketItem({ title: "A", ...extra });
      expect(out.ok).toBe(false);
    }
    expect(addItem).not.toHaveBeenCalled();
  });

  it("un refus du module garde son code, traduit côté écran", async () => {
    addItem.mockRejectedValue(new BucketError("title_too_long"));

    expect(await actions.addBucketItem({ title: "A" })).toEqual({
      ok: false,
      code: "title_too_long",
    });
  });

  it("rafraîchit la route après une écriture réussie, pas après un refus", async () => {
    await actions.addBucketItem({ title: "A" });
    expect(refresh).toHaveBeenCalledTimes(1);

    addItem.mockRejectedValue(new BucketError("invalid_params"));
    await actions.addBucketItem({ title: "" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("aucune erreur brute n'est renvoyée ni journalisée (erreur du pilote : { ok: false } seul)", async () => {
    addItem.mockRejectedValue(
      Object.assign(
        new Error("password authentication failed host ep-secret"),
        { code: "28P01" },
      ),
    );

    const out = await actions.addBucketItem({ title: "A" });

    expect(out).toEqual({ ok: false });
    const logged = JSON.stringify([
      vi.mocked(console.error).mock.calls,
      captureException.mock.calls.map((c) => String((c[0] as Error).message)),
    ]);
    expect(logged).not.toMatch(/ep-secret|password/);
  });

  it("relance les erreurs de contrôle de Next (redirect) au lieu de les avaler", async () => {
    const { redirect } = await import("next/navigation");
    addItem.mockImplementation(async () => redirect("/login"));

    await expect(actions.addBucketItem({ title: "A" })).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
  });

  it("jeton refusé par la base : renvoi vers /login (redirectIfRejectedToken)", async () => {
    addItem.mockRejectedValue(new Error("jeton"));
    redirectIfRejectedToken.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(actions.addBucketItem({ title: "A" })).rejects.toThrow();
  });
});

describe("updateBucketItem", () => {
  it("l'id vient de l'argument, pas du patch ; null efface la date", async () => {
    const out = await actions.updateBucketItem(ITEM_ID, {
      title: "Autre",
      dueOn: null,
      itemId: "ignoré-et-écrasé",
    });

    expect(out).toEqual({ ok: true });
    expect(updateItem).toHaveBeenCalledWith(
      SESSION.workspaceId,
      ITEM_ID,
      { title: "Autre", dueOn: null },
      { tx: true },
    );
  });

  it("refuse un champ inconnu avant toute écriture", async () => {
    const out = await actions.updateBucketItem(ITEM_ID, { doneAt: "x" });

    expect(out.ok).toBe(false);
    expect(updateItem).not.toHaveBeenCalled();
  });

  it("une entrée qui n'est pas un objet est refusée proprement", async () => {
    const out = await actions.updateBucketItem(ITEM_ID, "x");

    expect(out).toEqual({ ok: false, code: "invalid_params" });
    expect(updateItem).not.toHaveBeenCalled();
  });

  it("élément introuvable : code item_not_found", async () => {
    updateItem.mockRejectedValue(new BucketError("item_not_found"));

    expect(await actions.updateBucketItem(ITEM_ID, { title: "A" })).toEqual({
      ok: false,
      code: "item_not_found",
    });
  });
});

describe("markBucketDone et removeBucketItem", () => {
  it("markBucketDone passe le workspace de la session et le booléen", async () => {
    const out = await actions.markBucketDone(ITEM_ID, true);

    expect(setItemDone).toHaveBeenCalledWith(
      SESSION.workspaceId,
      ITEM_ID,
      true,
      { tx: true },
    );
    expect(out).toEqual({ ok: true });
  });

  it("markBucketDone : élément absent → code item_not_found", async () => {
    setItemDone.mockRejectedValue(new BucketError("item_not_found"));

    expect(await actions.markBucketDone(ITEM_ID, false)).toEqual({
      ok: false,
      code: "item_not_found",
    });
  });

  it("un identifiant qui n'est pas un uuid est refusé par le schéma, rien n'est écrit", async () => {
    const out = await actions.markBucketDone("pas-un-uuid", true);

    expect(out).toEqual({ ok: false, code: "invalid_params" });
    expect(withUserDb).not.toHaveBeenCalled();
  });

  it("removeBucketItem est idempotent : déjà supprimé → ok, route rafraîchie", async () => {
    removeItem.mockRejectedValue(new BucketError("item_not_found"));

    expect(await actions.removeBucketItem(ITEM_ID)).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("removeBucketItem : une panne reste une panne générique", async () => {
    removeItem.mockRejectedValue(
      Object.assign(new Error("boom"), { code: "08006" }),
    );

    expect(await actions.removeBucketItem(ITEM_ID)).toEqual({ ok: false });
  });

  it("chaque écriture ouvre une transaction du jeton de la session", async () => {
    await actions.addBucketItem({ title: "A" });
    await actions.updateBucketItem(ITEM_ID, { title: "B" });
    await actions.markBucketDone(ITEM_ID, true);
    await actions.removeBucketItem(ITEM_ID);

    expect(withUserDb.mock.calls.map((c) => c[0])).toEqual([
      "jwt",
      "jwt",
      "jwt",
      "jwt",
    ]);
  });
});
