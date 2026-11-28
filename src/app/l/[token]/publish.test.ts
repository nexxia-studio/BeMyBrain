// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const guestReadList = vi.hoisted(() => vi.fn());
const publishRev = vi.hoisted(() => vi.fn());
const report = vi.hoisted(() => vi.fn());
const deferAfterResponse = vi.hoisted(() => vi.fn());

vi.mock("@/db/guest-db", () => ({
  guestReadList,
  GuestDbError: class GuestDbError extends Error {
    constructor(readonly kind: string) {
      super("Accès invité");
    }
  },
}));
vi.mock("@/modules/shopping/realtime", () => ({
  publishRev,
  reportRealtimeFailure: report,
}));
vi.mock("@/lib/defer-after-response", () => ({ deferAfterResponse }));

import { GuestDbError } from "@/db/guest-db";

import { signalGuestWrite } from "./publish";

const CHANNEL = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.resetAllMocks();
  deferAfterResponse.mockImplementation((task: () => Promise<void>) => task());
});

describe("signalGuestWrite", () => {
  it("publie le rev et le canal relus en base (guest.read_list), après la réponse", async () => {
    guestReadList.mockResolvedValue({ channel_id: CHANNEL, rev: 12 });

    await signalGuestWrite("hash");

    expect(deferAfterResponse).toHaveBeenCalledTimes(1);
    expect(guestReadList).toHaveBeenCalledWith("hash");
    expect(publishRev).toHaveBeenCalledExactlyOnceWith(CHANNEL, 12);
  });

  it("lien révoqué entre l'écriture et la relecture : rien n'est publié ni signalé", async () => {
    guestReadList.mockRejectedValue(new GuestDbError("invalid-link"));

    await expect(signalGuestWrite("hash")).resolves.toBeUndefined();

    expect(publishRev).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it("base en panne : ne lève pas, signalé sans valeur", async () => {
    guestReadList.mockRejectedValue(new Error("hôte ep-secret"));

    await expect(signalGuestWrite("hash")).resolves.toBeUndefined();

    expect(publishRev).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith("read");
  });
});
