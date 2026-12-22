// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// Vrai registre, vrai runWebAction et vraie validation zod : seuls la base (withUserDb), les fonctions du
// module wishlist, l'aperçu réseau et la pose de l'image sont simulés.
const requireSession = vi.hoisted(() => vi.fn());
const requireSessionWithToken = vi.hoisted(() => vi.fn());
const redirectIfRejectedToken = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());
const fetchLinkPreview = vi.hoisted(() => vi.fn());
const addItem = vi.hoisted(() => vi.fn());
const getWishlistItemForUpdate = vi.hoisted(() => vi.fn());
const updateItem = vi.hoisted(() => vi.fn());
const setItemPurchased = vi.hoisted(() => vi.fn());
const removeItem = vi.hoisted(() => vi.fn());
const attachImage = vi.hoisted(() => vi.fn());
const withUserDb = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({
  requireSession,
  requireSessionWithToken,
  redirectIfRejectedToken,
}));
vi.mock("@/db/client", () => ({ withUserDb }));
vi.mock("next/cache", () => ({ refresh }));
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("@/modules/wishlist/link-preview", () => ({ fetchLinkPreview }));
vi.mock("@/modules/wishlist/mutations", () => ({
  addItem,
  updateItem,
  setItemPurchased,
  removeItem,
}));
vi.mock("@/modules/wishlist/queries", () => ({
  getWishlistItemForUpdate,
  listWishlistItems: vi.fn(),
}));
vi.mock("@/modules/wishlist/service", () => ({ attachImage }));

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
  withUserDb.mockImplementation(
    async (_token: string, fn: (tx: unknown, id: unknown) => unknown) =>
      fn({ tx: true }, { userId: SESSION.userId }),
  );
  addItem.mockImplementation(async (_w, input) =>
    wish({ title: input.title, url: input.url ?? null }),
  );
  getWishlistItemForUpdate.mockResolvedValue(wish());
  updateItem.mockImplementation(async (_w, _i, patch) =>
    wish({ url: patch.url === undefined ? LINK : patch.url }),
  );
  setItemPurchased.mockResolvedValue(wish());
  removeItem.mockResolvedValue(undefined);
  attachImage.mockResolvedValue({ applied: true });
  fetchLinkPreview.mockResolvedValue({
    ok: true,
    title: "AirPods Pro 2",
    imageUrl: "https://cdn.example/a.png",
    priceCents: 57900,
    brand: "Apple",
    categoryHint: null,
  });
});

describe("addWishlistItem", () => {
  describe("titre de repli", () => {
    const ROLEX = "https://www.rolex.com/watches/day-date/m228239-0033";

    it("titre vide + aperçu en échec : le nom du site", async () => {
      fetchLinkPreview.mockResolvedValue({ ok: false });

      const out = await actions.addWishlistItem({ title: "", url: ROLEX });

      expect(out.ok).toBe(true);
      expect(addItem).toHaveBeenCalledTimes(1);
      expect(addItem.mock.calls[0][1]).toMatchObject({ title: "rolex.com" });
    });

    it("titre vide + aperçu avec titre : le titre de l'aperçu", async () => {
      const out = await actions.addWishlistItem({ title: "  ", url: ROLEX });

      expect(out.ok).toBe(true);
      expect(addItem.mock.calls[0][1]).toMatchObject({
        title: "AirPods Pro 2",
      });
    });

    it("titre vide + aperçu sans titre lisible : le nom du site", async () => {
      fetchLinkPreview.mockResolvedValue({
        ok: true,
        title: "",
        imageUrl: null,
      });

      await actions.addWishlistItem({ title: "", url: ROLEX });

      expect(addItem.mock.calls[0][1]).toMatchObject({ title: "rolex.com" });
    });

    it("titre saisi + aperçu en échec : le titre saisi", async () => {
      fetchLinkPreview.mockResolvedValue({ ok: false });

      await actions.addWishlistItem({ title: "Ma montre", url: ROLEX });

      expect(addItem.mock.calls[0][1]).toMatchObject({ title: "Ma montre" });
    });

    it("sans lien, un titre vide reste refusé", async () => {
      const out = await actions.addWishlistItem({ title: "" });

      expect(out.ok).toBe(false);
      expect(addItem).not.toHaveBeenCalled();
    });

    it("l'ajout avec titre réussit après un aperçu en échec", async () => {
      fetchLinkPreview.mockResolvedValue({ ok: false });

      expect(await actions.previewLink(ROLEX)).toEqual({ ok: false });
      const out = await actions.addWishlistItem({
        title: "Montre",
        url: ROLEX,
      });

      expect(out.ok).toBe(true);
      expect(addItem.mock.calls[0][1]).toMatchObject({ title: "Montre" });
    });
  });

  it("l'échec de l'aperçu crée le souhait sans image et sans erreur bloquante", async () => {
    fetchLinkPreview.mockResolvedValue({ ok: false });

    const out = await actions.addWishlistItem({ title: "Vélo", url: LINK });

    expect(out).toMatchObject({ ok: true, item: { imageUrl: null } });
    expect(addItem).toHaveBeenCalledTimes(1);
    expect(attachImage).not.toHaveBeenCalled();
  });

  it("un aperçu qui lève crée aussi le souhait", async () => {
    fetchLinkPreview.mockRejectedValue(new Error("réseau"));

    const out = await actions.addWishlistItem({ title: "Vélo", url: LINK });

    expect(out.ok).toBe(true);
    expect(addItem).toHaveBeenCalledTimes(1);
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
    expect(addItem.mock.calls[0]![1].title).toBe("Mon titre");

    await actions.addWishlistItem({ title: "   ", url: LINK });
    expect(addItem.mock.calls[1]![1].title).toBe("AirPods Pro 2");
  });

  it("titre vide et aperçu sans titre : le nom du site est proposé, un refus du module reste un refus", async () => {
    fetchLinkPreview.mockResolvedValue({
      ok: true,
      title: null,
      imageUrl: null,
    });
    addItem.mockImplementation(async () => {
      throw new WishlistError("invalid_params");
    });

    const out = await actions.addWishlistItem({ title: "", url: LINK });

    expect(out).toEqual({ ok: false, code: "invalid_params" });
    expect(addItem.mock.calls[0]![1].title).toBe("boutique.example");
  });

  it("titre vide sans lien : refusé avant tout réseau", async () => {
    const out = await actions.addWishlistItem({ title: "" });

    expect(out).toEqual({ ok: false, code: "invalid_params" });
    expect(fetchLinkPreview).not.toHaveBeenCalled();
    expect(addItem).not.toHaveBeenCalled();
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
      addItem.mock.invocationCallOrder[0]!,
    );
    // l'image est posée par un appel séparé, après la création
    expect(addItem.mock.invocationCallOrder[0]).toBeLessThan(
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

    expect(addItem.mock.calls[0]![1].price).toBe("19,90");
  });

  it("un prix vide (espaces seuls) est absent à l'ajout, pas une erreur", async () => {
    const out = await actions.addWishlistItem({ title: "V", price: "   " });

    expect(out.ok).toBe(true);
    expect(addItem.mock.calls[0]![1]).toEqual({ title: "V" });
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
    expect(addItem).not.toHaveBeenCalled();
  });

  it("le workspaceId vient de la session", async () => {
    await actions.addWishlistItem({ title: "V" });

    expect(addItem.mock.calls[0]![0]).toBe(SESSION.workspaceId);
  });

  it("rafraîchit la route après une écriture réussie, pas après un refus", async () => {
    await actions.addWishlistItem({ title: "V" });
    expect(refresh).toHaveBeenCalledTimes(1);

    await actions.addWishlistItem({ title: "" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("aucune erreur brute n'est renvoyée (erreur du pilote : { ok: false } seul)", async () => {
    addItem.mockRejectedValue(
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
    addItem.mockImplementation(async () => redirect("/login"));

    await expect(actions.addWishlistItem({ title: "V" })).rejects.toMatchObject(
      { digest: expect.stringContaining("NEXT_REDIRECT") },
    );
  });

  it("jeton refusé par la base : renvoi vers /login (redirectIfRejectedToken), pas une panne muette", async () => {
    addItem.mockRejectedValue(new Error("jeton"));
    redirectIfRejectedToken.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(actions.addWishlistItem({ title: "V" })).rejects.toThrow();
  });
});

describe("updateWishlistItem", () => {
  const NEW_LINK = "https://boutique.example/velo-2";

  it("relance l'aperçu quand le lien change et pose l'image avec forUrl", async () => {
    updateItem.mockResolvedValue(wish({ url: NEW_LINK }));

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
    updateItem.mockResolvedValue(wish({ url: null }));
    await actions.updateWishlistItem(ITEM_ID, { url: null });

    expect(fetchLinkPreview).not.toHaveBeenCalled();
  });

  it("la modification n'est pas perdue si l'aperçu échoue", async () => {
    updateItem.mockResolvedValue(wish({ url: NEW_LINK }));
    fetchLinkPreview.mockResolvedValue({ ok: false });

    const out = await actions.updateWishlistItem(ITEM_ID, { url: NEW_LINK });

    expect(out).toMatchObject({ ok: true, item: { url: NEW_LINK } });
    expect(attachImage).not.toHaveBeenCalled();
  });

  it("retire les espaces du prix ; un prix vide l'efface", async () => {
    await actions.updateWishlistItem(ITEM_ID, { price: " 5 " });
    expect(updateItem.mock.calls[0]![2]).toEqual({ price: "5" });

    await actions.updateWishlistItem(ITEM_ID, { price: "  " });
    expect(updateItem.mock.calls[1]![2]).toEqual({ price: null });
  });

  it("refuse un champ inconnu avant toute écriture", async () => {
    const out = await actions.updateWishlistItem(ITEM_ID, {
      imageUrl: "https://x.example/a.png",
    });

    expect(out).toEqual({ ok: false, code: "invalid_params" });
    expect(updateItem).not.toHaveBeenCalled();
  });

  it("souhait introuvable : code item_not_found", async () => {
    updateItem.mockRejectedValue(new WishlistError("item_not_found"));

    expect(await actions.updateWishlistItem(ITEM_ID, { title: "A" })).toEqual({
      ok: false,
      code: "item_not_found",
    });
  });
});

describe("markPurchased et removeWishlistItem", () => {
  it("markPurchased passe le workspace de la session et le booléen", async () => {
    const out = await actions.markPurchased(ITEM_ID, true);

    expect(setItemPurchased).toHaveBeenCalledWith(
      SESSION.workspaceId,
      ITEM_ID,
      true,
      { tx: true },
    );
    expect(out.ok).toBe(true);
  });

  it("markPurchased : souhait absent → code générique item_not_found", async () => {
    setItemPurchased.mockRejectedValue(new WishlistError("item_not_found"));

    expect(await actions.markPurchased(ITEM_ID, false)).toEqual({
      ok: false,
      code: "item_not_found",
    });
  });

  it("removeWishlistItem est idempotent : déjà supprimé → ok", async () => {
    removeItem.mockRejectedValue(new WishlistError("item_not_found"));

    expect(await actions.removeWishlistItem(ITEM_ID)).toEqual({ ok: true });
  });

  it("removeWishlistItem déjà supprimé : la route est quand même rafraîchie", async () => {
    removeItem.mockRejectedValue(new WishlistError("item_not_found"));

    await actions.removeWishlistItem(ITEM_ID);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("removeWishlistItem : une panne reste une panne générique", async () => {
    removeItem.mockRejectedValue(
      Object.assign(new Error("boom"), { code: "08006" }),
    );

    expect(await actions.removeWishlistItem(ITEM_ID)).toEqual({ ok: false });
  });
});

describe("passage par le registre", () => {
  it("chaque écriture ouvre une transaction du jeton de la session, jamais pendant l'aperçu", async () => {
    await actions.addWishlistItem({ title: "V", url: LINK });
    await actions.updateWishlistItem(ITEM_ID, { title: "A" });
    await actions.markPurchased(ITEM_ID, true);
    await actions.removeWishlistItem(ITEM_ID);

    expect(withUserDb.mock.calls.map((c) => c[0])).toEqual([
      "jwt",
      "jwt",
      "jwt",
      "jwt",
    ]);
    expect(fetchLinkPreview.mock.invocationCallOrder[0]).toBeLessThan(
      withUserDb.mock.invocationCallOrder[0]!,
    );
  });

  it("un identifiant qui n'est pas un uuid est refusé par le schéma, rien n'est écrit", async () => {
    const out = await actions.markPurchased("pas-un-uuid", true);

    expect(out).toEqual({ ok: false, code: "invalid_params" });
    expect(withUserDb).not.toHaveBeenCalled();
  });
});

describe("previewLink : journal de la raison d'échec", () => {
  const warned = () =>
    vi.mocked(console.warn).mock.calls.map((c) => c.join(" "));

  it.each(["blocked", "timeout", "dns", "status", "url_refused"])(
    "journalise le code fixe « %s » d'un aperçu en échec",
    async (reason) => {
      fetchLinkPreview.mockResolvedValue({ ok: false, reason });

      await actions.previewLink(LINK);

      expect(warned()).toContain(`[wishlist] aperçu en échec : ${reason}`);
    },
  );

  it("journalise le statut HTTP après le code, sans l'URL ni l'hôte", async () => {
    fetchLinkPreview.mockResolvedValue({
      ok: false,
      reason: "blocked",
      status: 403,
    });

    await actions.previewLink(LINK);

    const lines = warned();
    expect(lines).toContain("[wishlist] aperçu en échec : blocked 403");
    expect(lines.join("\n")).not.toContain(new URL(LINK).hostname);
  });

  it.each([undefined, 42, 600, 403.5, "403"])(
    "ignore un statut invalide (%s)",
    async (status) => {
      fetchLinkPreview.mockResolvedValue({
        ok: false,
        reason: "status",
        status,
      });

      await actions.previewLink(LINK);

      expect(warned()).toContain("[wishlist] aperçu en échec : status");
    },
  );

  it("journalise « sans image » avec sa raison quand l'aperçu réussit sans image", async () => {
    fetchLinkPreview.mockResolvedValue({
      ok: true,
      title: "T",
      imageUrl: null,
      imageIssue: "refused",
    });

    await actions.previewLink(LINK);

    expect(warned()).toContain("[wishlist] aperçu sans image : refused");
  });

  it("ne journalise rien quand l'aperçu rend titre et image", async () => {
    fetchLinkPreview.mockResolvedValue({
      ok: true,
      title: "T",
      imageUrl: "https://cdn.example.com/a.png",
    });

    await actions.previewLink(LINK);

    expect(warned()).toEqual([]);
  });

  it("n'écrit jamais l'URL, l'hôte ni le message d'une erreur dans le journal", async () => {
    fetchLinkPreview.mockResolvedValue({ ok: false, reason: "blocked" });
    await actions.previewLink(LINK);
    fetchLinkPreview.mockRejectedValue(new Error("réseau interne 10.0.0.1"));
    await actions.previewLink(LINK);

    const logged = warned().join("\n");

    expect(logged).not.toContain(new URL(LINK).hostname);
    expect(logged).not.toContain("10.0.0.1");
    expect(logged).toContain("[wishlist] aperçu en échec : exception");
  });
});

describe("previewLink", () => {
  it("catégorie proposée d'après l'indice de catégorie, titre neutre", async () => {
    fetchLinkPreview.mockResolvedValue({
      ok: true,
      title: "Modèle X1",
      imageUrl: null,
      priceCents: null,
      brand: null,
      categoryHint: "Electronics > Headphones",
    });

    expect(await actions.previewLink(LINK)).toMatchObject({
      ok: true,
      categoryKey: "tech",
    });
  });

  it("renvoie titre et image, sans rien écrire", async () => {
    const out = await actions.previewLink(LINK);

    expect(out).toEqual({
      ok: true,
      title: "AirPods Pro 2",
      imageUrl: "https://cdn.example/a.png",
      priceCents: 57900,
      brand: "Apple",
      categoryKey: "tech",
    });
    expect(fetchLinkPreview.mock.calls[0]).toEqual([LINK]);
    expect(addItem).not.toHaveBeenCalled();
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
      priceCents: null,
      brand: null,
      categoryHint: null,
    });

    expect(await actions.previewLink(LINK)).toEqual({
      ok: true,
      title: "T",
      imageUrl: null,
      priceCents: null,
      brand: null,
      categoryKey: "other",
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
    expect(addItem).toHaveBeenCalled();
  });
});

describe("addWishlistItem : prix et marque de l'aperçu", () => {
  const add = (extra: Record<string, unknown> = {}) =>
    actions.addWishlistItem({ title: "Écouteurs", url: LINK, ...extra });

  it("sans prix ni marque : ceux de l'aperçu", async () => {
    await add();

    expect(addItem.mock.calls[0][1]).toMatchObject({
      price: "579.00",
      brand: "Apple",
    });
  });

  it("prix vide ou marque vide après retrait des espaces : ceux de l'aperçu", async () => {
    await add({ price: "  ", brand: "  " });

    expect(addItem.mock.calls[0][1]).toMatchObject({
      price: "579.00",
      brand: "Apple",
    });
  });

  it("prix et marque saisis : jamais remplacés", async () => {
    await add({ price: "200", brand: "Sony" });

    expect(addItem.mock.calls[0][1]).toMatchObject({
      price: "200",
      brand: "Sony",
    });
  });

  it("aperçu en échec : ni prix ni marque", async () => {
    fetchLinkPreview.mockResolvedValue({ ok: false });

    await add();

    const sent = addItem.mock.calls[0][1];
    expect(sent).not.toHaveProperty("price");
    expect(sent.brand ?? null).toBeNull();
  });

  it("prix de l'aperçu absent : aucun champ price", async () => {
    fetchLinkPreview.mockResolvedValue({
      ok: true,
      title: "T",
      imageUrl: null,
      priceCents: null,
      brand: null,
      categoryHint: null,
    });

    await add();

    expect(addItem.mock.calls[0][1]).not.toHaveProperty("price");
  });

  it("sans lien : rien n'est complété", async () => {
    await actions.addWishlistItem({ title: "Vélo" });

    expect(fetchLinkPreview).not.toHaveBeenCalled();
    expect(addItem.mock.calls[0][1]).not.toHaveProperty("price");
  });

  it("ne touche jamais à la catégorie", async () => {
    await add();

    expect(addItem.mock.calls[0][1]).not.toHaveProperty("categoryId");
  });

  it("fillFromPreview: false : ni prix ni marque complétés, le titre de repli reste", async () => {
    await actions.addWishlistItem(
      { title: "", url: LINK, price: "", brand: "" },
      { fillFromPreview: false },
    );

    const sent = addItem.mock.calls[0][1];
    expect(sent).not.toHaveProperty("price");
    expect(sent.brand).toBe("");
    expect(sent.title).toBe("AirPods Pro 2");
  });

  it("une option qui n'est pas le booléen false est ignorée", async () => {
    await actions.addWishlistItem({ title: "Écouteurs", url: LINK }, {
      fillFromPreview: "false",
    } as never);

    expect(addItem.mock.calls[0][1]).toMatchObject({ price: "579.00" });
  });
});
