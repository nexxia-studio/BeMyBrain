// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runActionWithToken: vi.fn(),
  channelBeforeWrite: vi.fn(),
  signalAfterWrite: vi.fn(),
  after: vi.fn(),
  order: [] as string[],
}));

vi.mock("@/lib/session", () => ({ redirectIfRejectedToken: vi.fn() }));
vi.mock("@/modules/actions/run", () => ({
  runActionWithToken: mocks.runActionWithToken,
}));
vi.mock("@/lib/locale-cookie", () => ({ syncLocaleCookie: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/modules/shopping/write-signal", () => ({
  channelBeforeWrite: mocks.channelBeforeWrite,
  signalAfterWrite: mocks.signalAfterWrite,
}));

import { ActionError } from "@/modules/actions/errors";

import { runWebAction } from "./web-action";

const WS = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.order.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.channelBeforeWrite.mockResolvedValue("ancien-canal");
  mocks.after.mockImplementation((task: () => Promise<void>) => {
    mocks.order.push("after");
    void task();
  });
  mocks.runActionWithToken.mockImplementation(async () => {
    mocks.order.push("action");
    return { name: "shopping.addItem", access: "write", result: { rev: 3 } };
  });
});

describe("runWebAction : signal temps réel", () => {
  it("signale APRÈS l'action réussie, avec le canal lu avant", async () => {
    await runWebAction("jwt", WS, "app", "shopping.addItem", {});

    expect(mocks.order).toEqual(["action", "after"]);
    expect(mocks.channelBeforeWrite).toHaveBeenCalledWith(
      "shopping.addItem",
      "jwt",
      WS,
    );
    expect(mocks.signalAfterWrite).toHaveBeenCalledWith(
      "shopping.addItem",
      { rev: 3 },
      "ancien-canal",
      "jwt",
      WS,
    );
  });

  it("n'envoie rien quand l'action échoue (rollback), refus ou panne", async () => {
    mocks.runActionWithToken.mockRejectedValueOnce(
      new ActionError("invalid_params"),
    );
    mocks.runActionWithToken.mockRejectedValueOnce(new Error("panne"));

    await runWebAction("jwt", WS, "app", "shopping.addItem", {});
    await runWebAction("jwt", WS, "app", "shopping.addItem", {});

    expect(mocks.after).not.toHaveBeenCalled();
    expect(mocks.signalAfterWrite).not.toHaveBeenCalled();
  });

  it("une lecture n'envoie rien", async () => {
    mocks.runActionWithToken.mockResolvedValue({
      name: "shopping.listItems",
      access: "read",
      result: {},
    });

    await runWebAction("jwt", WS, "app", "shopping.listItems", {});

    expect(mocks.signalAfterWrite).not.toHaveBeenCalled();
  });

  it("hors requête Next (`after` refuse), le signal est envoyé sur place et l'écriture reste réussie", async () => {
    mocks.after.mockImplementation(() => {
      throw new Error("after hors requête");
    });

    const outcome = await runWebAction(
      "jwt",
      WS,
      "app",
      "shopping.addItem",
      {},
    );

    expect(outcome).toEqual({ ok: true, result: { rev: 3 } });
    expect(mocks.signalAfterWrite).toHaveBeenCalledTimes(1);
  });
});
