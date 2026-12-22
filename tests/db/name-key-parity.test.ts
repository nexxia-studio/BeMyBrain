// @vitest-environment node
import { Pool } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { nameKey } from "@/modules/core/name-key";

import { createAsUser } from "../factories/backend-tx";
import { deleteClientsFixture, insertProContext } from "../factories/clients";
import {
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../factories/core";
import { tagged } from "../factories/refusal";

// Parité de `nameKey` (JS) et de la colonne générée `clients.name_key` (migration 0018), lue en app_backend.
// On compare les deux calculs, pas une forme attendue (spec, « Comparaison SQL et JS »). Chaque client est créé
// dans sa propre transaction annulée : rien ne reste, et les noms de même clé ne se heurtent pas à l'unique.

vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "tests/db/name-key-parity.test.ts : DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = new Pool({ connectionString: ownerUrl, max: 1 });
const backend = new Pool({ connectionString: backendUrl, max: 1 });
const f = newCoreFixture();
let contextId = "";

beforeAll(async () => {
  await tagged(
    (async () => {
      await insertCoreFixture(owner, f);
      contextId = await insertProContext(owner, f.workspaceA, `pro-${f.run}`);
    })(),
  );
});

afterAll(async () => {
  try {
    await tagged(
      (async () => {
        await deleteClientsFixture(owner, f);
        await deleteCoreFixture(owner, f);
      })(),
    );
  } finally {
    await Promise.all([owner.end(), backend.end()]);
  }
});

const asUser = createAsUser(backend);

const NAMES = [
  "Gemology",
  "gémology",
  "GÉMOLOGY",
  "Éléonore",
  "Façade",
  "Ñandú",
  "\u00e9cole", // é précomposé
  "e\u0301cole", // e + accent combinant
  "Straße",
  "Ægir",
  "Œuvre",
  "ﬁne",
  "Café ☕",
  "İstanbul",
  "  Modifs   site  ",
  "HElo Cosmetics",
  "Ouate",
  "Ouate France",
];

describe("name_key : même résultat en SQL et en JS", () => {
  it.each(NAMES)("%j", async (name) => {
    const stored = await tagged(
      asUser(f.userA, async (db) => {
        const result = await db.query<{ name_key: string }>(
          "insert into clients (workspace_id, context_id, name) values ($1, $2, $3) returning name_key",
          [f.workspaceA, contextId, name],
        );
        return result.rows[0].name_key;
      }),
    );

    expect(nameKey(name)).toBe(stored);
  });
});
