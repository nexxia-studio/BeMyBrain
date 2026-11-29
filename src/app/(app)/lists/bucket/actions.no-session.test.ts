// @vitest-environment node
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { describe, expect, it, vi } from "vitest";

// Vraies gardes de session, vrai redirect de Next ; seule la lecture du jeton est simulée.
const getSessionToken = vi.hoisted(() => vi.fn(async () => null));
const resolveMembership = vi.hoisted(() => vi.fn());
const withUserDb = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/server", () => ({ getSessionToken }));
vi.mock("@/modules/core/membership", () => ({ resolveMembership }));
vi.mock("@/db/client", () => ({ withUserDb }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      host: "bemybrain.test",
      "x-forwarded-proto": "https",
      "next-action": "408598b1af6ee1d3946827f5f62fd65e1f908928e8",
    }),
}));

import * as actions from "./actions";
import * as categoryActions from "./category-actions";

const ID = "3c6d1f0e-8a2b-4c5d-9e7f-0a1b2c3d4e5f";

describe("Server Actions de la bucket list sans session", () => {
  it.each([
    ["addBucketItem", () => actions.addBucketItem({ title: "A" })],
    ["updateBucketItem", () => actions.updateBucketItem(ID, { title: "A" })],
    ["markBucketDone", () => actions.markBucketDone(ID, true)],
    ["removeBucketItem", () => actions.removeBucketItem(ID)],
    [
      "saveBucketCategory",
      () => categoryActions.saveBucketCategory({ name: "Jardin" }),
    ],
    ["removeBucketCategory", () => categoryActions.removeBucketCategory(ID)],
  ])(
    "%s refuse par une redirection vers /login, sans base",
    async (_n, call) => {
      const error = await call().catch((reason: unknown) => reason);

      expect(isRedirectError(error)).toBe(true);
      expect((error as { digest: string }).digest).toContain(";/login;");
      expect(withUserDb).not.toHaveBeenCalled();
    },
  );
});
