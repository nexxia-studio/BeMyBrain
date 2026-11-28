// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { channelBeforeWrite, signalAfterWrite } from "./write-signal";

const CURRENT = "11111111-1111-4111-8111-111111111111";
const OLD = "22222222-2222-4222-8222-222222222222";
const WS = "33333333-3333-4333-8333-333333333333";

const mocks = vi.hoisted(() => ({
  publishRev: vi.fn(),
  report: vi.fn(),
  getShoppingChannel: vi.fn(),
  withUserDb: vi.fn(),
  isRejectedToken: vi.fn(),
}));
vi.mock("./realtime", () => ({
  publishRev: mocks.publishRev,
  reportRealtimeFailure: mocks.report,
}));
vi.mock("./queries", () => ({ getShoppingChannel: mocks.getShoppingChannel }));
vi.mock("@/db/client", () => ({ withUserDb: mocks.withUserDb }));
vi.mock("@/modules/core/membership", () => ({
  isRejectedToken: mocks.isRejectedToken,
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.withUserDb.mockImplementation((_token, fn) => fn({}));
  mocks.getShoppingChannel.mockResolvedValue({ channelId: CURRENT, rev: 9 });
});

describe("signalAfterWrite", () => {
  it.each([
    "shopping.addItem",
    "shopping.checkItem",
    "shopping.uncheckItem",
    "shopping.renameItem",
    "shopping.removeItem",
    "shopping.moveItemToAisle",
  ])("%s : publie le rev lu en base sur le canal courant", async (name) => {
    await signalAfterWrite(name, { rev: 1 }, null, "jeton", WS);

    expect(mocks.publishRev).toHaveBeenCalledExactlyOnceWith(CURRENT, 9);
    expect(mocks.getShoppingChannel).toHaveBeenCalledWith(WS, {});
  });

  it("vider les cochés sans rien supprimer : aucune écriture, aucun signal", async () => {
    await signalAfterWrite(
      "shopping.clearChecked",
      { removed: 0, rev: 4 },
      null,
      "jeton",
      WS,
    );
    await signalAfterWrite(
      "shopping.clearChecked",
      { removed: 2, rev: 5 },
      null,
      "jeton",
      WS,
    );

    expect(mocks.publishRev).toHaveBeenCalledTimes(1);
  });

  it("setAisleOrder, lectures et actions inconnues ne publient rien et ne lisent rien", async () => {
    for (const name of [
      "shopping.setAisleOrder",
      "shopping.listItems",
      "shopping.getShareStatus",
      "shopping.revealShareLink",
      "tasks.create",
    ])
      await signalAfterWrite(name, {}, null, "jeton", WS);

    expect(mocks.publishRev).not.toHaveBeenCalled();
    expect(mocks.withUserDb).not.toHaveBeenCalled();
  });

  it("créer le lien : signal seulement si un lien vient d'être créé", async () => {
    await signalAfterWrite(
      "shopping.createShareLink",
      { created: false },
      null,
      "jeton",
      WS,
    );
    await signalAfterWrite(
      "shopping.createShareLink",
      { created: true },
      null,
      "jeton",
      WS,
    );

    expect(mocks.publishRev).toHaveBeenCalledExactlyOnceWith(CURRENT, 9);
  });

  it.each(["shopping.regenerateShareLink", "shopping.revokeShareLink"])(
    "%s : le signal part sur l'ANCIEN canal, pas sur le nouveau",
    async (name) => {
      // rev avant l'écriture = 8 ; la transaction du partage l'a fait avancer, la base rend 9.
      const revBefore = 8;

      await signalAfterWrite(name, {}, OLD, "jeton", WS);

      expect(mocks.publishRev).toHaveBeenCalledExactlyOnceWith(OLD, 9);
      expect(mocks.publishRev.mock.calls[0]![1]).toBeGreaterThan(revBefore);
    },
  );

  it("révoquer sans canal d'avant : rien n'est publié (jamais sur le nouveau canal)", async () => {
    await signalAfterWrite(
      "shopping.revokeShareLink",
      undefined,
      null,
      "j",
      WS,
    );

    expect(mocks.publishRev).not.toHaveBeenCalled();
  });

  it("sans liste : rien n'est publié", async () => {
    mocks.getShoppingChannel.mockResolvedValue(null);

    await signalAfterWrite("shopping.addItem", { rev: 1 }, null, "jeton", WS);

    expect(mocks.publishRev).not.toHaveBeenCalled();
  });

  it("une panne de lecture ne lève pas, signalée sans valeur", async () => {
    mocks.withUserDb.mockRejectedValue(
      new Error("hôte ep-secret mot de passe"),
    );

    await expect(
      signalAfterWrite("shopping.addItem", { rev: 1 }, null, "jeton", WS),
    ).resolves.toBeUndefined();

    expect(mocks.report).toHaveBeenCalledExactlyOnceWith("read");
    expect(JSON.stringify(mocks.report.mock.calls)).not.toContain("secret");
  });

  it("un jeton expiré pendant after() : retour silencieux, rien signalé", async () => {
    const expired = new Error("jeton expiré");
    mocks.withUserDb.mockRejectedValue(expired);
    mocks.isRejectedToken.mockImplementation((e) => e === expired);

    await expect(
      signalAfterWrite("shopping.addItem", { rev: 1 }, null, "jeton", WS),
    ).resolves.toBeUndefined();

    expect(mocks.report).not.toHaveBeenCalled();
    expect(mocks.publishRev).not.toHaveBeenCalled();
  });
});

describe("channelBeforeWrite", () => {
  it("lit le canal courant seulement pour révoquer et régénérer", async () => {
    mocks.getShoppingChannel.mockResolvedValue({ channelId: OLD, rev: 3 });

    expect(
      await channelBeforeWrite("shopping.revokeShareLink", "jeton", WS),
    ).toBe(OLD);
    expect(
      await channelBeforeWrite("shopping.regenerateShareLink", "jeton", WS),
    ).toBe(OLD);
    expect(
      await channelBeforeWrite("shopping.addItem", "jeton", WS),
    ).toBeNull();
    expect(await channelBeforeWrite(42, "jeton", WS)).toBeNull();
    expect(mocks.withUserDb).toHaveBeenCalledTimes(2);
  });

  it("panne de lecture : null, sans lever", async () => {
    mocks.withUserDb.mockRejectedValue(new Error("boom"));

    expect(
      await channelBeforeWrite("shopping.revokeShareLink", "jeton", WS),
    ).toBeNull();
    expect(mocks.report).toHaveBeenCalledWith("read");
  });

  it("jeton expiré entre la garde et la lecture : null, rien signalé", async () => {
    const expired = new Error("jeton expiré");
    mocks.withUserDb.mockRejectedValue(expired);
    mocks.isRejectedToken.mockImplementation((e) => e === expired);

    expect(
      await channelBeforeWrite("shopping.revokeShareLink", "jeton", WS),
    ).toBeNull();
    expect(mocks.report).not.toHaveBeenCalled();
  });
});
