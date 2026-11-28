// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const guestAddItem = vi.hoisted(() => vi.fn());
const guestSetChecked = vi.hoisted(() => vi.fn());
const guestReadOverrides = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());
const cleanLabelSpy = vi.hoisted(() => vi.fn());
const unstableRethrow = vi.hoisted(() => vi.fn());
const signalGuestWrite = vi.hoisted(() => vi.fn());

vi.mock("@/db/guest-db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/db/guest-db")>()),
  guestAddItem,
  guestSetChecked,
  guestReadOverrides,
}));
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("./publish", () => ({ signalGuestWrite }));
vi.mock("next/navigation", () => ({ unstable_rethrow: unstableRethrow }));
vi.mock("@/modules/shopping/mutations", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/modules/shopping/mutations")>();
  return {
    ...actual,
    cleanLabel: (label: unknown) => {
      calls.push("cleanLabel");
      cleanLabelSpy(label);
      return actual.cleanLabel(label);
    },
  };
});

import { GuestDbError, type GuestDbErrorKind } from "@/db/guest-db";

import { addGuestItem, setGuestChecked } from "./actions";
import { CHECK_LIMIT, resetCheckLimit } from "./rate-limit";
import { hashGuestToken } from "./token";

const TOKEN = "Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmF";
const HASH = hashGuestToken(TOKEN);
const ITEM_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  calls.length = 0;
  unstableRethrow.mockReset();
  signalGuestWrite.mockReset();
  resetCheckLimit();
  guestReadOverrides.mockImplementation(async () => {
    calls.push("guestReadOverrides");
    return [];
  });
  guestAddItem.mockImplementation(async () => {
    calls.push("guestAddItem");
    return { id: ITEM_ID, label: "lait", aisle_key: "dairyEggs", rev: 5 };
  });
  guestSetChecked.mockResolvedValue({ rev: 6 });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("addGuestItem", () => {
  it("nettoie le libellé AVANT d'appeler guestAddItem (ordre des appels)", async () => {
    await addGuestItem(TOKEN, "  lait   demi-écrémé ");

    expect(calls.indexOf("cleanLabel")).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("cleanLabel")).toBeLessThan(
      calls.indexOf("guestAddItem"),
    );
    expect(guestAddItem).toHaveBeenCalledWith(
      HASH,
      "lait demi-écrémé",
      expect.any(String),
    );
  });

  it("classe par le dictionnaire, puis par la correction du propriétaire (lue côté serveur)", async () => {
    await addGuestItem(TOKEN, "lait");
    expect(guestAddItem).toHaveBeenLastCalledWith(HASH, "lait", "dairyEggs");

    guestReadOverrides.mockResolvedValue([
      { keyword: "lait", aisle_key: "drinks" },
      { keyword: "inconnu", aisle_key: "pas-un-rayon" },
    ]);
    await addGuestItem(TOKEN, "Lait");
    expect(guestAddItem).toHaveBeenLastCalledWith(HASH, "Lait", "drinks");
  });

  it("renvoie la révision et rien d'autre", async () => {
    expect(await addGuestItem(TOKEN, "lait")).toEqual({ ok: true, rev: 5 });
  });

  it("refuse sans appeler la base : jeton mal formé, libellé non texte, vide ou énorme", async () => {
    const results = [
      await addGuestItem("court", "lait"),
      await addGuestItem(TOKEN, undefined as unknown as string),
      await addGuestItem(TOKEN, ""),
      await addGuestItem(TOKEN, "x".repeat(401)),
      await addGuestItem(TOKEN, "‮fdp"),
      await addGuestItem(TOKEN, "   "),
    ];

    expect(results).toEqual([
      { ok: false, code: "invalid-link" },
      { ok: false, code: "invalid-input" },
      { ok: false, code: "invalid-input" },
      { ok: false, code: "invalid-input" },
      { ok: false, code: "invalid-input" },
      { ok: false, code: "invalid-input" },
    ]);
    expect(guestAddItem).not.toHaveBeenCalled();
    expect(guestReadOverrides).not.toHaveBeenCalled();
  });

  it("81 caractères : label-too-long, sans appel à la base", async () => {
    expect(await addGuestItem(TOKEN, "x".repeat(81))).toEqual({
      ok: false,
      code: "label-too-long",
    });
    expect(guestAddItem).not.toHaveBeenCalled();
  });

  it.each([
    "invalid-link",
    "label-too-long",
    "list-full",
    "rate-limited",
    "invalid-input",
    "item-not-found",
    "busy",
    "isolation",
    "unavailable",
  ] as GuestDbErrorKind[])("traduit %s en code fixe", async (kind) => {
    guestAddItem.mockRejectedValue(new GuestDbError(kind, "GL001"));

    expect(await addGuestItem(TOKEN, "lait")).toEqual({
      ok: false,
      code: kind,
    });
  });

  it("une erreur brute du pilote devient « unavailable » sans fuite", async () => {
    guestAddItem.mockRejectedValue(
      Object.assign(new Error(`connexion ${TOKEN} ep-secret`), {
        client: { password: "pw" },
      }),
    );

    const result = await addGuestItem(TOKEN, "lait");

    expect(result).toEqual({ ok: false, code: "unavailable" });
    const out = JSON.stringify([
      result,
      vi.mocked(console.error).mock.calls,
      captureException.mock.calls.map(([e, hint]) => [
        (e as Error).message,
        hint,
      ]),
    ]);
    for (const secret of [TOKEN, HASH, "ep-secret", "pw", "lait"])
      expect(out).not.toContain(secret);
  });

  it("relance les erreurs de contrôle de Next en tête du catch", async () => {
    const control = new Error("NEXT_REDIRECT");
    guestAddItem.mockRejectedValue(control);
    unstableRethrow.mockImplementation((error: unknown) => {
      throw error;
    });

    await expect(addGuestItem(TOKEN, "lait")).rejects.toBe(control);
    expect(unstableRethrow).toHaveBeenCalledWith(control);
  });

  it("les refus attendus ne vont pas à Sentry, les pannes oui (sans donnée)", async () => {
    guestAddItem.mockRejectedValue(new GuestDbError("list-full", "GL003"));
    await addGuestItem(TOKEN, "lait");
    expect(captureException).not.toHaveBeenCalled();

    guestAddItem.mockRejectedValue(new GuestDbError("unavailable"));
    await addGuestItem(TOKEN, "lait");
    expect(captureException).toHaveBeenCalledTimes(1);
  });
});

describe("setGuestChecked", () => {
  it("coche par le hachage du jeton et renvoie la révision", async () => {
    expect(await setGuestChecked(TOKEN, ITEM_ID, true)).toEqual({
      ok: true,
      rev: 6,
    });
    expect(guestSetChecked).toHaveBeenCalledWith(HASH, ITEM_ID, true);
  });

  it("refuse sans appeler la base : jeton mal formé, identifiant ou booléen invalides", async () => {
    const results = [
      await setGuestChecked("court", ITEM_ID, true),
      await setGuestChecked(TOKEN, "pas-un-uuid", true),
      await setGuestChecked(TOKEN, ITEM_ID, "oui" as unknown as boolean),
    ];

    expect(results).toEqual([
      { ok: false, code: "invalid-link" },
      { ok: false, code: "invalid-input" },
      { ok: false, code: "invalid-input" },
    ]);
    expect(guestSetChecked).not.toHaveBeenCalled();
  });

  it("limite les cochages par lien : au-delà de la limite, rate-limited sans appel à la base", async () => {
    for (let i = 0; i < CHECK_LIMIT; i += 1)
      expect((await setGuestChecked(TOKEN, ITEM_ID, i % 2 === 0)).ok).toBe(
        true,
      );

    expect(await setGuestChecked(TOKEN, ITEM_ID, true)).toEqual({
      ok: false,
      code: "rate-limited",
    });
    expect(guestSetChecked).toHaveBeenCalledTimes(CHECK_LIMIT);
    // Un autre lien a sa propre fenêtre.
    expect((await setGuestChecked("Q".repeat(43), ITEM_ID, true)).ok).toBe(
      true,
    );
  });

  it.each(["item-not-found", "invalid-link", "busy"] as GuestDbErrorKind[])(
    "traduit %s en code fixe",
    async (kind) => {
      guestSetChecked.mockRejectedValue(new GuestDbError(kind));

      expect(await setGuestChecked(TOKEN, ITEM_ID, true)).toEqual({
        ok: false,
        code: kind,
      });
    },
  );
});

describe("signal temps réel de l'invité", () => {
  it("signale après un ajout réussi, avec le hachage du jeton seulement", async () => {
    await addGuestItem(TOKEN, "lait");

    expect(signalGuestWrite).toHaveBeenCalledExactlyOnceWith(HASH);
  });

  it("signale après un cochage réussi", async () => {
    await setGuestChecked(TOKEN, ITEM_ID, true);

    expect(signalGuestWrite).toHaveBeenCalledExactlyOnceWith(HASH);
  });

  it("ne signale rien quand l'écriture échoue", async () => {
    guestAddItem.mockRejectedValue(new GuestDbError("list-full"));
    guestSetChecked.mockRejectedValue(new GuestDbError("invalid-link"));

    await addGuestItem(TOKEN, "lait");
    await setGuestChecked(TOKEN, ITEM_ID, true);
    await addGuestItem("trop-court", "lait");

    expect(signalGuestWrite).not.toHaveBeenCalled();
  });
});
