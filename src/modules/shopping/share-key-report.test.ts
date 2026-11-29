// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  reportShareKeyRejected,
  resetShareKeyReports,
} from "./share-key-report";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ captureException }));

beforeEach(() => {
  captureException.mockClear();
  resetShareKeyReports();
});

describe("reportShareKeyRejected", () => {
  it("ne signale qu'une fois par raison et par processus", () => {
    reportShareKeyRejected("decrypt");
    reportShareKeyRejected("decrypt");

    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("signale séparément le chiffrement et le déchiffrement, avec un message fixe", () => {
    reportShareKeyRejected("encrypt");
    reportShareKeyRejected("decrypt");

    expect(captureException).toHaveBeenCalledTimes(2);
    expect(captureException.mock.calls[0]![0].message).toBe(
      "SHARE_TOKEN_KEY refusée",
    );
  });
});
