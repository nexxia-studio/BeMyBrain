// @vitest-environment node
import { sql } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createTestUserDb } from "../../../tests/factories/as-user";
import {
  deleteClientsFixture,
  insertProContext,
} from "../../../tests/factories/clients";
import {
  createOwnerPool,
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../../../tests/factories/core";
import { errorTag, rejectionTag } from "../../../tests/factories/error-tag";
import { FOREIGN_KEY_VIOLATION } from "../../../tests/factories/refusal";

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
// Espace Pro du workspace A ; contextB est Pro dans B.
let proA = "";

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => errorTag(e),
  );

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  proA = await insertProContext(owner, f.workspaceA, `pro-A-${f.run}`);
});

beforeEach(async () => {
  await deleteClientsFixture(owner, f);
});

afterAll(async () => {
  try {
    await deleteClientsFixture(owner, f);
    await deleteCoreFixture(owner, f);
  } finally {
    await Promise.all([owner.end(), db.end()]);
  }
});

/** Catégorie posée par le propriétaire (SQL direct, sans passer par le module). */
async function seed(
  workspace: string,
  context: string,
  name: string,
  position: number,
): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into task_categories (workspace_id, context_id, name, position)
     values ($1, $2, $3, $4) returning id`,
    [workspace, context, name, position],
  );
  return rows[0]!.id;
}

import {
  archiveTaskCategory,
  moveTaskCategory,
  saveTaskCategory,
  unarchiveTaskCategory,
} from "./categories";
import {
  getTaskCategory,
  getTaskCategoryByName,
  listTaskCategories,
} from "./queries";
import { createStarterCategories } from "./starter-categories";

// Isolation des catégories de tâches (constitution 5), withUserDb réel en rôle app_backend : un utilisateur du
// workspace B vise le workspace A. Rien n'est lu ni écrit.

describe("isolation des catégories entre deux workspaces", () => {
  it("B ne lit aucune catégorie de A (liste, id, nom)", async () => {
    const idA = await seed(f.workspaceA, proA, "SEO", 0);
    await seed(f.workspaceB, f.contextB, "Beta", 0);

    const list = await db.asUser(f.userB, (tx) =>
      listTaskCategories(f.workspaceB, {}, tx),
    );
    const byId = await db.asUser(f.userB, (tx) =>
      getTaskCategory(f.workspaceB, idA, tx),
    );
    const byName = await db.asUser(f.userB, (tx) =>
      getTaskCategoryByName(f.workspaceB, f.contextB, "SEO", tx),
    );

    expect(list.map((c) => c.name)).toEqual(["Beta"]);
    expect(byId).toBeNull();
    expect(byName).toBeNull();
  });

  it("l'utilisateur de B qui vise le workspace A ne lit ni n'écrit rien (RLS)", async () => {
    const idA = await seed(f.workspaceA, proA, "SEO", 0);
    await seed(f.workspaceA, proA, "Support", 1);

    const list = await db.asUser(f.userB, (tx) =>
      listTaskCategories(f.workspaceA, {}, tx),
    );
    const created = await codeOf(
      db.asUser(f.userB, (tx) =>
        saveTaskCategory(f.workspaceA, { contextId: proA, name: "Intrus" }, tx),
      ),
    );
    const renamed = await codeOf(
      db.asUser(f.userB, (tx) =>
        saveTaskCategory(f.workspaceA, { id: idA, name: "Piraté" }, tx),
      ),
    );
    const moved = await codeOf(
      db.asUser(f.userB, (tx) =>
        moveTaskCategory(f.workspaceA, { id: idA, direction: "down" }, tx),
      ),
    );
    const archived = await codeOf(
      db.asUser(f.userB, (tx) => archiveTaskCategory(f.workspaceA, idA, tx)),
    );
    const unarchived = await codeOf(
      db.asUser(f.userB, (tx) => unarchiveTaskCategory(f.workspaceA, idA, tx)),
    );
    const starter = await codeOf(
      db.asUser(f.userB, (tx) =>
        createStarterCategories(f.workspaceA, proA, tx),
      ),
    );

    expect(list).toEqual([]);
    expect(created).toBe("context_not_found");
    expect(renamed).toBe("category_not_found");
    expect(moved).toBe("category_not_found");
    expect(archived).toBe("category_not_found");
    expect(unarchived).toBe("category_not_found");
    expect(starter).toBe("context_not_found");
    const { rows } = await owner.query(
      "select name, position, archived_at from task_categories where workspace_id = $1 order by position",
      [f.workspaceA],
    );
    expect(rows).toEqual([
      { name: "SEO", position: 0, archived_at: null },
      { name: "Support", position: 1, archived_at: null },
    ]);
  });

  it("B ne crée pas de catégorie dans l'espace de A, même en visant son propre workspace (module)", async () => {
    const code = await codeOf(
      db.asUser(f.userB, (tx) =>
        saveTaskCategory(f.workspaceB, { contextId: proA, name: "Intrus" }, tx),
      ),
    );

    expect(code).toBe("context_not_found");
  });

  it("B ne pose pas une catégorie de son workspace dans l'espace de A en SQL direct : FOREIGN_KEY_VIOLATION", async () => {
    const tag = await rejectionTag(
      db.asUser(f.userB, (tx) =>
        tx.execute(sql`insert into task_categories (workspace_id, context_id, name, position)
          values (${f.workspaceB}::uuid, ${proA}::uuid, 'Pirate', 0)`),
      ),
    );

    expect(tag).toBe(FOREIGN_KEY_VIOLATION);
  });
});
