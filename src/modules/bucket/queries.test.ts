// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestUserDb } from "../../../tests/factories/as-user";
import {
  createOwnerPool,
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../../../tests/factories/core";
import {
  deleteListsFixture,
  insertListsFixture,
  newListsFixture,
} from "../../../tests/factories/lists";

// Délai propre aux tests base de ce fichier (la base éphémère de la CI est environ cinq fois plus lente).
vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = createOwnerPool(ownerUrl);
const db = createTestUserDb(backendUrl);
const f = newCoreFixture();
const l = newListsFixture();

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  await insertListsFixture(owner, f, l);
});

afterAll(async () => {
  try {
    await deleteListsFixture(owner, f);
    await deleteCoreFixture(owner, f);
  } finally {
    await Promise.all([owner.end(), db.end()]);
  }
});

import { addItem } from "./mutations";
import { getBucketItem, listBucketItems } from "./queries";

// Lectures du module bucket contre la branche test (migration 0016 requise : rouge en local avant fusion,
// preuve par la CI éphémère). Le workspace A porte l'élément de la fixture ; on y ajoute des éléments datés.

async function seed(title: string, dueOn?: string) {
  return db.asUser(f.userA, (tx) =>
    addItem(f.workspaceA, { title, ...(dueOn ? { dueOn } : {}) }, tx),
  );
}

describe("listBucketItems", () => {
  it("tri des non faits : date croissante, sans date en dernier ; faits à part", async () => {
    const tard = await seed("tri-tard", "2041-01-01");
    const passe = await seed("tri-passé", "2001-01-01");
    const sans = await seed("tri-sans");
    await owner.query(`update bucket_items set done_at = now() where id = $1`, [
      tard.id,
    ]);

    const { open, done } = await db.asUser(f.userA, (tx) =>
      listBucketItems(f.workspaceA, tx),
    );

    const ids = open.map((i) => i.id);
    expect(ids.indexOf(passe.id)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(passe.id)).toBeLessThan(ids.indexOf(sans.id));
    expect(ids).not.toContain(tard.id);
    expect(done.map((i) => i.id)).toContain(tard.id);
    // tous les non faits datés précèdent tous les non datés
    const firstUndated = open.findIndex((i) => i.dueOn === null);
    expect(open.slice(firstUndated).every((i) => i.dueOn === null)).toBe(true);
  });

  it("ne lit que le workspace demandé", async () => {
    const { open, done } = await db.asUser(f.userA, (tx) =>
      listBucketItems(f.workspaceA, tx),
    );

    expect([...open, ...done].map((i) => i.id)).not.toContain(l.bucketItemB);
  });

  it("getBucketItem renvoie null pour un id inconnu", async () => {
    const item = await db.asUser(f.userA, (tx) =>
      getBucketItem(f.workspaceA, "00000000-0000-4000-8000-000000000000", tx),
    );

    expect(item).toBeNull();
  });
});
