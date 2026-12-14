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
let proA2 = "";

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  proA1 = await insertProContext(owner, f.workspaceA, `pro-A1-${f.run}`);
  proA2 = await insertProContext(owner, f.workspaceA, `pro-A2-${f.run}`);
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

import { getClient, getClientByName, listClients } from "./queries";

describe("listClients", () => {
  it("liste groupée : chaque client suivi de ses marques, avec parentName et brandCount (archivées non comptées)", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    await seed(f.workspaceA, proA1, "Gemology", { parent: helo });
    await seed(f.workspaceA, proA1, "Ouate", { parent: helo, archived: true });
    await seed(f.workspaceA, proA1, "Alpha");
    await seed(f.workspaceA, proA2, "Zeta");

    const list = await db.asUser(f.userA, (tx) =>
      listClients(f.workspaceA, {}, tx),
    );

    expect(list.map((c) => [c.name, c.parentName, c.brandCount])).toEqual([
      ["Alpha", null, 0],
      ["HElo Cosmetics", null, 1],
      ["Gemology", "HElo Cosmetics", 0],
      ["Zeta", null, 0],
    ]);
  });

  it("includeArchived rend les archivés ; contextId limite à un espace", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    await seed(f.workspaceA, proA1, "Ouate", { parent: helo, archived: true });
    await seed(f.workspaceA, proA2, "Zeta");

    const all = await db.asUser(f.userA, (tx) =>
      listClients(
        f.workspaceA,
        { includeArchived: true, contextId: proA1 },
        tx,
      ),
    );

    expect(all.map((c) => [c.name, c.archived])).toEqual([
      ["HElo Cosmetics", false],
      ["Ouate", true],
    ]);
  });

  it("query : préfixe, sans casse ni accents, mot interne et forme compacte", async () => {
    await seed(f.workspaceA, proA1, "HElo Cosmetics");
    await seed(f.workspaceA, proA1, "Gémology");
    await seed(f.workspaceA, proA1, "Modifs site");

    const byQuery = async (query: string) =>
      (
        await db.asUser(f.userA, (tx) =>
          listClients(f.workspaceA, { query }, tx),
        )
      ).map((c) => c.name);

    expect(await byQuery("gemo")).toEqual(["Gémology"]);
    expect(await byQuery("cosm")).toEqual(["HElo Cosmetics"]);
    expect(await byQuery("modifssite")).toEqual(["Modifs site"]);
  });
});

describe("listClients : recherche vide", () => {
  it("query vide ou d'espaces seuls : liste complète", async () => {
    await seed(f.workspaceA, proA1, "Alpha");
    await seed(f.workspaceA, proA1, "Beta");

    const empty = await db.asUser(f.userA, (tx) =>
      listClients(f.workspaceA, { query: "" }, tx),
    );
    const blank = await db.asUser(f.userA, (tx) =>
      listClients(f.workspaceA, { query: "   " }, tx),
    );

    expect(empty.map((c) => c.name)).toEqual(["Alpha", "Beta"]);
    expect(blank.map((c) => c.name)).toEqual(["Alpha", "Beta"]);
  });
});

describe("getClient et getClientByName", () => {
  it("retrouve un client par nom (casse, accents), archivé compris, sinon null", async () => {
    const id = await seed(f.workspaceA, proA1, "Gémology", { archived: true });

    const byName = await db.asUser(f.userA, (tx) =>
      getClientByName(f.workspaceA, "  GEMOLOGY ", tx),
    );
    const byId = await db.asUser(f.userA, (tx) =>
      getClient(f.workspaceA, id, tx),
    );
    const none = await db.asUser(f.userA, (tx) =>
      getClientByName(f.workspaceA, "Inconnu", tx),
    );

    expect(byName).toMatchObject({ id, archived: true });
    expect(byId).toMatchObject({ id, name: "Gémology", contextId: proA1 });
    expect(none).toBeNull();
  });
});
