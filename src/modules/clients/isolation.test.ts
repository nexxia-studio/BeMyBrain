// @vitest-environment node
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
// Espaces Pro du workspace A (le contexte de la fixture, côté A, est Privé) ; contextB est Pro dans B.
let proA1 = "";

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => errorTag(e),
  );

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  proA1 = await insertProContext(owner, f.workspaceA, `pro-A1-${f.run}`);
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

/** Client posé par le propriétaire (SQL direct, sans passer par le module). */
async function seed(
  workspace: string,
  context: string,
  name: string,
  opts: { parent?: string; archived?: boolean } = {},
): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into clients (workspace_id, context_id, parent_id, name, archived_at)
     values ($1, $2, $3, $4, $5) returning id`,
    [
      workspace,
      context,
      opts.parent ?? null,
      name,
      opts.archived ? new Date() : null,
    ],
  );
  return rows[0]!.id;
}

import { createClient, renameClient } from "./mutations";
import { getClient, getClientByName, listClients } from "./queries";
import { FOREIGN_KEY_VIOLATION } from "../../../tests/factories/refusal";
import { sql } from "drizzle-orm";

// Isolation du module clients (constitution 5), withUserDb réel en rôle app_backend : un utilisateur du
// workspace B vise le workspace A. Rien n'est lu ni écrit. B a son espace Pro (contextB).

describe("isolation des clients entre deux workspaces", () => {
  it("B ne lit aucun client de A (liste, id, nom)", async () => {
    const idA = await seed(f.workspaceA, proA1, "Gemology");
    await seed(f.workspaceB, f.contextB, "Beta");

    const list = await db.asUser(f.userB, (tx) =>
      listClients(f.workspaceB, {}, tx),
    );
    const byId = await db.asUser(f.userB, (tx) =>
      getClient(f.workspaceB, idA, tx),
    );
    const byName = await db.asUser(f.userB, (tx) =>
      getClientByName(f.workspaceB, "Gemology", tx),
    );

    expect(list.map((c) => c.name)).toEqual(["Beta"]);
    expect(byId).toBeNull();
    expect(byName).toBeNull();
  });

  it("l'utilisateur de B qui vise le workspace A ne lit ni n'écrit rien (RLS)", async () => {
    const idA = await seed(f.workspaceA, proA1, "Gemology");

    const list = await db.asUser(f.userB, (tx) =>
      listClients(f.workspaceA, {}, tx),
    );
    const created = await codeOf(
      db.asUser(f.userB, (tx) =>
        createClient(f.workspaceA, { name: "Intrus", contextId: proA1 }, tx),
      ),
    );
    const renamed = await codeOf(
      db.asUser(f.userB, (tx) =>
        renameClient(f.workspaceA, { id: idA, name: "Piraté" }, tx),
      ),
    );

    expect(list).toEqual([]);
    expect(created).toBe("context_not_found");
    expect(renamed).toBe("client_not_found");
    const { rows } = await owner.query(
      "select name from clients where id = $1",
      [idA],
    );
    expect(rows[0]).toEqual({ name: "Gemology" });
  });

  it("B ne peut ni nommer un espace de A ni rattacher une marque à un client de A (module)", async () => {
    const idA = await seed(f.workspaceA, proA1, "Gemology");

    const withContext = await codeOf(
      db.asUser(f.userB, (tx) =>
        createClient(f.workspaceB, { name: "Marque", contextId: proA1 }, tx),
      ),
    );
    const withParent = await codeOf(
      db.asUser(f.userB, (tx) =>
        createClient(f.workspaceB, { name: "Marque", parentId: idA }, tx),
      ),
    );

    expect(withContext).toBe("context_not_found");
    expect(withParent).toBe("client_not_found");
  });

  it("B ne rattache pas un client à un parent de A en SQL direct : FOREIGN_KEY_VIOLATION", async () => {
    const idA = await seed(f.workspaceA, proA1, "Gemology");

    const tag = await rejectionTag(
      db.asUser(f.userB, (tx) =>
        tx.execute(sql`insert into clients (workspace_id, context_id, parent_id, name)
          values (${f.workspaceB}::uuid, ${f.contextB}::uuid, ${idA}::uuid, 'Marque pirate')`),
      ),
    );

    expect(tag).toBe(FOREIGN_KEY_VIOLATION);
  });
});
