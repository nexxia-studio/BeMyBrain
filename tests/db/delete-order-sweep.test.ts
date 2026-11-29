// @vitest-environment node
import { afterAll, describe, expect, it } from "vitest";

import { createOwnerPool } from "../factories/core";
import { errorTag } from "../factories/error-tag";
import { DELETE_ORDER } from "../factories/sweep-fixtures";

// Nécessite la branche Neon test (DATABASE_TEST_URL) : rouge en local sans elle, preuve par la CI éphémère.

const ownerUrl = process.env.DATABASE_TEST_URL;
if (!ownerUrl) {
  throw new Error(
    "tests/db/delete-order-sweep.test.ts : DATABASE_TEST_URL requise (branche Neon test). Voir .env.example.",
  );
}

const owner = createOwnerPool(ownerUrl);
afterAll(async () => {
  await owner.end().catch(() => undefined);
});

describe("balayage des fixtures : DELETE_ORDER couvre toutes les tables qui référencent workspaces", () => {
  it("chaque table à clé étrangère vers workspaces figure dans DELETE_ORDER (workspaces exclue)", async () => {
    let tables: string[];
    try {
      const result = await owner.query<{ table_name: string }>(
        `select distinct c.conrelid::regclass::text as table_name
           from pg_constraint c
          where c.contype = 'f'
            and c.confrelid = 'public.workspaces'::regclass
            and c.conrelid <> 'public.workspaces'::regclass`,
      );
      tables = result.rows.map((r) => r.table_name.replace(/^public\./, ""));
    } catch (error) {
      throw new Error(`lecture du catalogue en échec (${errorTag(error)})`);
    }

    const missing = tables.filter(
      (t) => !(DELETE_ORDER as readonly string[]).includes(t),
    );

    expect(tables.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });
});
