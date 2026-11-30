// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { UserTx } from "@/db/client";

import { getWishlistItemForUpdate } from "./queries";

// Test pur : la requête de lecture du lien d'avant pose bien `FOR UPDATE` (la preuve de base est dans
// queries.test.ts, rouge en local avant fusion de la migration 0016).
const W = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const I = "3c6d1f0e-8a2b-4c5d-9e7f-0a1b2c3d4e5f";

describe("getWishlistItemForUpdate", () => {
  it("verrouille la ligne : la chaîne de requête se termine par .for('update')", async () => {
    const calls: string[] = [];
    const chain: Record<string, unknown> = {};
    for (const name of ["select", "from", "where"]) {
      chain[name] = vi.fn(() => {
        calls.push(name);
        return chain;
      });
    }
    chain.for = vi.fn(async (mode: string) => {
      calls.push(`for:${mode}`);
      return [];
    });

    const out = await getWishlistItemForUpdate(
      W,
      I,
      chain as unknown as UserTx,
    );

    expect(calls).toEqual(["select", "from", "where", "for:update"]);
    expect(out).toBeNull();
  });
});
