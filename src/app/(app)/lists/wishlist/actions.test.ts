// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireSession = vi.hoisted(() => vi.fn());
const requireSessionWithToken = vi.hoisted(() => vi.fn());
const redirectIfRejectedToken = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());
const fetchLinkPreview = vi.hoisted(() => vi.fn());
const createItem = vi.hoisted(() => vi.fn());
const editItem = vi.hoisted(() => vi.fn());
const markItemPurchased = vi.hoisted(() => vi.fn());
const deleteItem = vi.hoisted(() => vi.fn());
const attachImage = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({
  requireSession,
  requireSessionWithToken,
  redirectIfRejectedToken,
}));
vi.mock("next/cache", () => ({ refresh }));
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("@/modules/wishlist/link-preview", () => ({ fetchLinkPreview }));
vi.mock("@/modules/wishlist/service", () => ({
  createItem,
  editItem,
  markItemPurchased,
  deleteItem,
  attachImage,
}));

import { WishlistError } from "@/modules/wishlist/errors";

import * as actions from "./actions";
import {
  PREVIEW_LIMIT,
  PREVIEW_WINDOW_MS,
  resetPreviewLimit,
} from "./preview-guard";

const SESSION = {
  userId: "dc42fa70-09a7-4038-a3bb-f61dda854910",
  workspaceId: "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b",
  workspaceName: "BeMyBrain",
};
const OTHER_USER = "11111111-2222-4333-8444-555555555555";
const ITEM_ID = "3c6d1f0e-8a2b-4c5d-9e7f-0a1b2c3d4e5f";
const LINK = "https://boutique.example/velo";

const wish = (over: Record<string, unknown> = {}) => ({
  id: ITEM_ID,
  title: "Vélo",
  url: LINK,
  imageUrl: null,
  priceCents: null,
  priority: "medium",
  categoryId: "c",
  purchasedAt: null,
  createdAt: new Date(0),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  resetPreviewLimit();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  redirectIfRejectedToken.mockResolvedValue(undefined);
  requireSession.mockResolvedValue(SESSION);
  requireSessionWithToken.mockResolvedValue({ session: SESSION, token: "jwt" });
  createItem.mockImplementation(async (_t, _w, input) =>
    wish({ title: input.title, url: input.url ?? null }),
  );
  editItem.mockImplementation(async (_t, _w, _i, patch) => ({
    before: wish(),
    item: wish({ url: patch.url === undefined ? LINK : patch.url }),
  }));
  markItemPurchased.mockResolvedValue(wish());
  deleteItem.mockResolvedValue(undefined);
  attachImage.mockResolvedValue({ applied: true });
  fetchLinkPreview.mockResolvedValue({
    ok: true,
    title: "Titre de la page",
    imageUrl: "https://cdn.example/a.png",
  });
});

describe("addWishlistItem", () => {
  it("l'échec de l'aperçu crée le souhait sans image et sans erreur bloquante", async () => {
    fetchLinkPreview.mockResolvedValue({ ok: false });

    const out = await actions.addWishlistItem({ title: "Vélo", url: LINK });

    expect(out).toMatchObject({ ok: true, item: { imageUrl: null } });
    expect(createItem).toHaveBeenCalledTimes(1);
    expect(attachImage).not.toHaveBeenCalled();
  });

  it("un aperçu qui lève crée aussi le souhait", async () => {
    fetchLinkPreview.mockRejectedValue(new Error("réseau"));

    const out = await actions.addWishlistItem({ title: "Vélo", url: LINK });

    expect(out.ok).toBe(true);
    expect(createItem).toHaveBeenCalledTimes(1);
  });

  it("une image non posée (erreur base) garde le souhait créé", async () => {
    attachImage.mockRejectedValue(
      Object.assign(new Error("x"), { code: "XX000" }),
    );

    const out = await actions.addWishlistItem({ title: "Vélo", url: LINK });

    expect(out).toMatchObject({ ok: true, item: { imageUrl: null } });
  });

  it("le titre n'est pré-rempli par l'aperçu que si le champ est vide", async () => {
    await actions.addWishlistItem({ title: "Mon titre", url: LINK });
    expect(createItem.mock.calls[0]![2].title).toBe("Mon titre");

    await actions.addWishlistItem({ title: "   ", url: LINK });
    expect(createItem.mock.calls[1]![2].title).toBe("Titre de la page");
  });

  it("titre vide et aperçu sans titre : erreur de validation, aucun souhait", async () => {
    fetchLinkPreview.mockResolvedValue({
      ok: true,
      title: null,
      imageUrl: null,
    });
    createItem.mockImplementation(async () => {
      throw new WishlistError("invalid_params");
    });

    const out = await actions.addWishlistItem({ title: "", url: LINK });

    expect(out).toEqual({ ok: false, code: "invalid_params" });
    expect(createItem.mock.calls[0]![2].title).toBe("");
  });

  it("titre vide sans lien : refusé avant tout réseau", async () => {
    const out = await actions.addWishlistItem({ title: "" });

    expect(out).toEqual({ ok: false, code: "invalid_params" });
    expect(fetchLinkPreview).not.toHaveBeenCalled();
    expect(createItem).not.toHaveBeenCalled();
  });

  it("n'appelle aucun aperçu sans lien, ni sur un lien refusé", async () => {
    await actions.addWishlistItem({ title: "Vélo" });
    const bad = await actions.addWishlistItem({
      title: "Vélo",
      url: "http://boutique.example/",
    });

    expect(fetchLinkPreview).not.toHaveBeenCalled();
    expect(bad).toEqual({ ok: false, code: "invalid_url" });
  });

  it("appelle fetchLinkPreview avec la forme canonique du lien et un seul argument", async () => {
    await actions.addWishlistItem({
      title: "V",
      url: "https://Boutique.example",
    });

    expect(fetchLinkPreview.mock.calls[0]).toEqual([
      "https://boutique.example/",
    ]);
  });

  it("attachImage reçoit le workspace de la session, l'id, l'image, forUrl et la transaction", async () => {
    await actions.addWishlistItem({ title: "Vélo", url: LINK });

    expect(attachImage).toHaveBeenCalledWith(
      "jwt",
      SESSION.workspaceId,
      ITEM_ID,
      "https://cdn.example/a.png",
      LINK,
    );
  });

  it("{ applied: false } est ignoré : pas d'erreur, image absente du retour", async () => {
    attachImage.mockResolvedValue({ applied: false });

    const out = await actions.addWishlistItem({ title: "Vélo", url: LINK });

    expect(out).toMatchObject({ ok: true, item: { imageUrl: null } });
  });

  it("l'aperçu a lieu avant la création, jamais pendant une transaction", async () => {
    await actions.addWishlistItem({ title: "Vélo", url: LINK });

    expect(fetchLinkPreview.mock.invocationCallOrder[0]).toBeLessThan(
      createItem.mock.invocationCallOrder[0]!,
    );
    // l'image est posée par un appel séparé, après la création
    expect(createItem.mock.invocationCallOrder[0]).toBeLessThan(
      attachImage.mock.invocationCallOrder[0]!,
    );
  });

  it.each([
    ["http", "http://cdn.example/a.png"],
    ["hôte interne", "https://127.0.0.1/a.png"],
    ["localhost", "https://localhost/a.png"],
    ["réseau privé", "https://192.168.1.10/a.png"],
    ["identifiants", "https://u:p@cdn.example/a.png"],
  ])("l'URL d'image %s n'est pas stockée", async (_n, image) => {
    fetchLinkPreview.mockResolvedValue({
      ok: true,
      title: "T",
      imageUrl: image,
    });

    const out = await actions.addWishlistItem({ title: "Vélo", url: LINK });

    expect(out.ok).toBe(true);
    expect(attachImage).not.toHaveBeenCalled();
  });

  it("retire les espaces autour du prix avant le module", async () => {
    await actions.addWishlistItem({ title: "V", price: "  19,90 " });

    expect(createItem.mock.calls[0]![2].price).toBe("19,90");
  });

  it("un prix vide (espaces seuls) est absent à l'ajout, pas une erreur", async () => {
    const out = await actions.addWishlistItem({ title: "V", price: "   " });

    expect(out.ok).toBe(true);
    expect(createItem.mock.calls[0]![2]).toEqual({ title: "V" });
  });

  it.each([
    ["workspaceId", { workspaceId: "autre" }],
    ["imageUrl", { imageUrl: "https://cdn.example/a.png" }],
    ["kind", { kind: "bucket" }],
    ["purchasedAt", { purchasedAt: "2026-01-01" }],
  ])("refuse un champ %s venu du client", async (_n, extra) => {
    // Le vrai parseur refuse ; le module est simulé : l'action doit refuser avant d'écrire.
    const out = await actions.addWishlistItem({ title: "V", ...extra });

    expect(out).toEqual({ ok: false, code: "invalid_params" });
    expect(createItem).not.toHaveBeenCalled();
  });

  it("le workspaceId vient de la session", async () => {
    await actions.addWishlistItem({ title: "V" });

    expect(createItem.mock.calls[0]![1]).toBe(SESSION.workspaceId);
  });

  it("rafraîchit la route après une écriture réussie, pas après un refus", async () => {
    await actions.addWishlistItem({ title: "V" });
    expect(refresh).toHaveBeenCalledTimes(1);

    await actions.addWishlistItem({ title: "" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("aucune erreur brute n'est renvoyée (erreur du pilote : { ok: false } seul)", async () => {
    createItem.mockRejectedValue(
      Object.assign(
        new Error("password authentication failed host ep-secret"),
        {
          code: "28P01",
        },
      ),
    );

    const out = await actions.addWishlistItem({ title: "V" });

    expect(out).toEqual({ ok: false });
    expect(JSON.stringify(out)).not.toMatch(/ep-secret|password/);
    const logged = JSON.stringify([
      vi.mocked(console.error).mock.calls,
      captureException.mock.calls.map((c) => String((c[0] as Error).message)),
    ]);
    expect(logged).not.toMatch(/ep-secret|password/);
    expect(logged).toContain("28P01");
  });

  it("relance les erreurs de contrôle de Next (redirect) au lieu de les avaler", async () => {
    const { redirect } = await import("next/navigation");
    createItem.mockImplementation(async () => redirect("/login"));

    await expect(actions.addWishlistItem({ title: "V" })).rejects.toMatchObject(
      { digest: expect.stringContaining("NEXT_REDIRECT") },
    );
  });

  it("jeton refusé par la base : renvoi vers /login (redirectIfRejectedToken), pas une panne muette", async () => {
    createItem.mockRejectedValue(new Error("jeton"));
    redirectIfRejectedToken.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(actions.addWishlistItem({ title: "V" })).rejects.toThrow();
  });
});

describe("updateWishlistItem", () => {
  const NEW_LINK = "https://boutique.example/velo-2";

  it("relance l'aperçu quand le lien change et pose l'image avec forUrl", async () => {
    editItem.mockResolvedValue({
      before: wish(),
      item: wish({ url: NEW_LINK }),
    });

    const out = await actions.updateWishlistItem(ITEM_ID, { url: NEW_LINK });

    expect(fetchLinkPreview).toHaveBeenCalledWith(NEW_LINK);
    expect(attachImage).toHaveBeenCalledWith(
      "jwt",
      SESSION.workspaceId,
      ITEM_ID,
      "https://cdn.example/a.png",
      NEW_LINK,
    );
    expect(out).toMatchObject({
      ok: true,
      item: { imageUrl: "https://cdn.example/a.png" },
    });
  });

  it("aucun aperçu si le lien est inchangé", async () => {
    await actions.updateWishlistItem(ITEM_ID, { url: LINK, title: "Autre" });

    expect(fetchLinkPreview).not.toHaveBeenCalled();
    expect(attachImage).not.toHaveBeenCalled();
  });

  it("aucun aperçu si le lien n'est pas dans la modification, ni s'il est retiré", async () => {
    await actions.updateWishlistItem(ITEM_ID, { title: "Autre" });
    editItem.mockResolvedValue({ before: wish(), item: wish({ url: null }) });
    await actions.updateWishlistItem(ITEM_ID, { url: null });

    expect(fetchLinkPreview).not.toHaveBeenCalled();
  });

  it("la modification n'est pas perdue si l'aperçu échoue", async () => {
    editItem.mockResolvedValue({
      before: wish(),
      item: wish({ url: NEW_LINK }),
    });
    fetchLinkPreview.mockResolvedValue({ ok: false });

    const out = await actions.updateWishlistItem(ITEM_ID, { url: NEW_LINK });

    expect(out).toMatchObject({ ok: true, item: { url: NEW_LINK } });
    expect(attachImage).not.toHaveBeenCalled();
  });

  it("retire les espaces du prix ; un prix vide l'efface", async () => {
    await actions.updateWishlistItem(ITEM_ID, { price: " 5 " });
    expect(editItem.mock.calls[0]![3]).toEqual({ price: "5" });

    await actions.updateWishlistItem(ITEM_ID, { price: "  " });
    expect(editItem.mock.calls[1]![3]).toEqual({ price: null });
  });

  it("refuse un champ inconnu avant toute écriture", async () => {
    const out = await actions.updateWishlistItem(ITEM_ID, {
      imageUrl: "https://x.example/a.png",
    });

    expect(out).toEqual({ ok: false, code: "invalid_params" });
    expect(editItem).not.toHaveBeenCalled();
  });

  it("souhait introuvable : code item_not_found", async () => {
    editItem.mockRejectedValue(new WishlistError("item_not_found"));

    expect(await actions.updateWishlistItem(ITEM_ID, { title: "A" })).toEqual({
      ok: false,
      code: "item_not_found",
    });
  });
});

describe("markPurchased et removeWishlistItem", () => {
  it("markPurchased passe le workspace de la session et le booléen", async () => {
    const out = await actions.markPurchased(ITEM_ID, true);

    expect(markItemPurchased).toHaveBeenCalledWith(
      "jwt",
      SESSION.workspaceId,
      ITEM_ID,
      true,
    );
    expect(out.ok).toBe(true);
  });

  it("markPurchased : souhait absent → code générique item_not_found", async () => {
    markItemPurchased.mockRejectedValue(new WishlistError("item_not_found"));

    expect(await actions.markPurchased(ITEM_ID, false)).toEqual({
      ok: false,
      code: "item_not_found",
    });
  });

  it("removeWishlistItem est idempotent : déjà supprimé → ok", async () => {
    deleteItem.mockRejectedValue(new WishlistError("item_not_found"));

    expect(await actions.removeWishlistItem(ITEM_ID)).toEqual({ ok: true });
  });

  it("removeWishlistItem : une panne reste une panne générique", async () => {
    deleteItem.mockRejectedValue(
      Object.assign(new Error("boom"), { code: "08006" }),
    );

    expect(await actions.removeWishlistItem(ITEM_ID)).toEqual({ ok: false });
  });
});

describe("previewLink", () => {
  it("renvoie titre et image, sans rien écrire", async () => {
    const out = await actions.previewLink(LINK);

    expect(out).toEqual({
      ok: true,
      title: "Titre de la page",
      imageUrl: "https://cdn.example/a.png",
    });
    expect(fetchLinkPreview.mock.calls[0]).toEqual([LINK]);
    expect(createItem).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("lien refusé, aperçu en échec ou qui lève → { ok: false }", async () => {
    expect(await actions.previewLink("http://x.example/")).toEqual({
      ok: false,
    });
    fetchLinkPreview.mockResolvedValue({ ok: false });
    expect(await actions.previewLink(LINK)).toEqual({ ok: false });
    fetchLinkPreview.mockRejectedValue(new Error("réseau interne 10.0.0.1"));
    expect(await actions.previewLink(LINK)).toEqual({ ok: false });
  });

  it("l'image renvoyée est revérifiée (hôte interne retiré)", async () => {
    fetchLinkPreview.mockResolvedValue({
      ok: true,
      title: "T",
      imageUrl: "https://10.0.0.1/a.png",
    });

    expect(await actions.previewLink(LINK)).toEqual({
      ok: true,
      title: "T",
      imageUrl: null,
    });
  });

  it("la 11e demande de la minute est refusée, un autre utilisateur n'est pas affecté, la fenêtre se vide", async () => {
    vi.useFakeTimers();
    try {
      for (let i = 0; i < PREVIEW_LIMIT; i++) {
        expect((await actions.previewLink(LINK)).ok).toBe(true);
      }
      fetchLinkPreview.mockClear();
      expect(await actions.previewLink(LINK)).toEqual({ ok: false });
      expect(fetchLinkPreview).not.toHaveBeenCalled();

      requireSession.mockResolvedValue({ ...SESSION, userId: OTHER_USER });
      expect((await actions.previewLink(LINK)).ok).toBe(true);

      requireSession.mockResolvedValue(SESSION);
      vi.advanceTimersByTime(PREVIEW_WINDOW_MS);
      expect((await actions.previewLink(LINK)).ok).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("la limite s'applique aussi aux aperçus de l'ajout : le souhait est créé sans aperçu", async () => {
    for (let i = 0; i < PREVIEW_LIMIT; i++) await actions.previewLink(LINK);
    fetchLinkPreview.mockClear();

    const out = await actions.addWishlistItem({ title: "V", url: LINK });

    expect(out.ok).toBe(true);
    expect(fetchLinkPreview).not.toHaveBeenCalled();
    expect(createItem).toHaveBeenCalled();
  });
});
