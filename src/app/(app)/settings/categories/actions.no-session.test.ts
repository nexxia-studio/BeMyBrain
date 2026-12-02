// @vitest-environment node
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { describe, expect, it, vi } from "vitest";

// Test réel : la vraie requireSessionWithToken et le vrai redirect de Next, seule la lecture du jeton de
// session est simulée (aucun cookie). Le registre est espionné : rien ne doit être lancé sans session.
const getSessionToken = vi.hoisted(() => vi.fn(async () => null));
const resolveMembership = vi.hoisted(() => vi.fn());
const runActionWithToken = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/server", () => ({ getSessionToken }));
vi.mock("@/modules/core/membership", () => ({ resolveMembership }));
vi.mock("@/modules/actions/run", () => ({ runActionWithToken }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      host: "bemybrain.test",
      "x-forwarded-proto": "https",
      "next-action": "408598b1af6ee1d3946827f5f62fd65e1f908928e8",
      referer: "https://bemybrain.test/settings/categories",
    }),
}));

import * as actions from "./actions";

describe("Server Actions non publiques de Réglages > categories", () => {
  it.each(Object.entries(actions))(
    "%s appelée sans session est refusée",
    async (_name, run) => {
      const error = await (run as (p: unknown) => Promise<unknown>)({
        name: "x",
        context: "Nexxia",
      }).catch((reason: unknown) => reason);

      expect(isRedirectError(error)).toBe(true);
      expect((error as { digest: string }).digest).toContain(
        ";/login?next=%2Fsettings%2Fcategories;",
      );
      expect(resolveMembership).not.toHaveBeenCalled();
      expect(runActionWithToken).not.toHaveBeenCalled();
    },
  );
});
