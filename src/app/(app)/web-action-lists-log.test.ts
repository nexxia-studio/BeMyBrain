// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const runActionWithToken = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({ redirectIfRejectedToken: vi.fn() }));
vi.mock("@/modules/actions/run", () => ({ runActionWithToken }));
vi.mock("@/lib/locale-cookie", () => ({ syncLocaleCookie: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("@/modules/shopping/write-signal", () => ({
  channelBeforeWrite: vi.fn(async () => null),
  signalAfterWrite: vi.fn(async () => {}),
}));

import { runWebAction } from "./web-action";

const WORKSPACE = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";

function everythingLogged(): string {
  const show = (_key: string, value: unknown): unknown =>
    value instanceof Error
      ? {
          ...value,
          name: value.name,
          message: value.message,
          cause: value.cause,
        }
      : value;
  return JSON.stringify(
    [
      ...[console.log, console.info, console.warn, console.error].flatMap(
        (spy) => vi.mocked(spy).mock.calls,
      ),
      ...captureException.mock.calls,
    ],
    show,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const level of ["log", "info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation(() => {});
});

describe("runWebAction : pannes des actions wishlist et bucket", () => {
  it.each(["wishlist.addItem", "wishlist.updateItem", "bucket.addItem"])(
    "%s : l'erreur brute du pilote (hôte, mot de passe) n'est ni journalisée ni envoyée à Sentry, seule son étiquette l'est",
    async (name) => {
      runActionWithToken.mockRejectedValueOnce(
        Object.assign(
          new Error("password authentication failed host ep-secret"),
          {
            code: "28P01",
          },
        ),
      );

      const outcome = await runWebAction("jwt", WORKSPACE, "app", name, {});

      expect(outcome).toEqual({ ok: false });
      const logged = everythingLogged();
      expect(logged).not.toMatch(/ep-secret|password/);
      expect(logged).toContain("28P01");
      expect(logged).toContain(name);
    },
  );
});
