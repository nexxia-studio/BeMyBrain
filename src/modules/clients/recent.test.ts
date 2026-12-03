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
  deleteTasksOfFixture,
  insertClientTask,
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
  await deleteTasksOfFixture(owner, f);
  await deleteClientsFixture(owner, f);
});

afterAll(async () => {
  try {
    await deleteTasksOfFixture(owner, f);
    await deleteClientsFixture(owner, f);
    await deleteCoreFixture(owner, f);
  } finally {
    await Promise.all([owner.end(), db.end()]);
  }
});

/** Client posé par le propriétaire (SQL direct, sans passer par le module). `archivedAt` fixe l'horodatage. */
async function seed(
  workspace: string,
  context: string,
  name: string,
  opts: { parent?: string; archivedAt?: Date } = {},
): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into clients (workspace_id, context_id, parent_id, name, archived_at)
     values ($1, $2, $3, $4, $5) returning id`,
    [workspace, context, opts.parent ?? null, name, opts.archivedAt ?? null],
  );
  return rows[0]!.id;
}

import { countOpenTasksByClient, listRecentClients } from "./queries";

const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 10, minutes, 0));

describe("listRecentClients", () => {
  /** Une tâche du workspace A dans l'espace proA1, créée à la minute donnée. */
  const task = (
    clientId: string,
    minutes: number,
    opts: { trashed?: boolean } = {},
  ) =>
    insertClientTask(owner, {
      workspaceId: f.workspaceA,
      userId: f.userA,
      contextId: proA1,
      clientId,
      createdAt: at(minutes),
      ...opts,
    });

  it("trie par dernière tâche active, la plus récente d'abord, un client une seule fois", async () => {
    const a = await seed(f.workspaceA, proA1, "Alpha");
    const b = await seed(f.workspaceA, proA1, "Beta");
    const c = await seed(f.workspaceA, proA1, "Gamma");
    await task(a, 1);
    await task(a, 30);
    await task(b, 20);
    await task(c, 5);

    const list = await db.asUser(f.userA, (tx) =>
      listRecentClients(f.workspaceA, tx),
    );

    expect(list.map((x) => x.name)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(list[0]).toMatchObject({
      id: a,
      contextId: proA1,
      parentId: null,
      archived: false,
    });
  });

  it("ignore une tâche à la corbeille et un client sans tâche active", async () => {
    const a = await seed(f.workspaceA, proA1, "Alpha");
    const b = await seed(f.workspaceA, proA1, "Beta");
    await seed(f.workspaceA, proA1, "Sans tâche");
    await task(a, 50, { trashed: true });
    await task(a, 10);
    await task(b, 20);

    const list = await db.asUser(f.userA, (tx) =>
      listRecentClients(f.workspaceA, tx),
    );

    // Alpha compte à 10 (sa tâche de 50 est à la corbeille) : Beta le passe.
    expect(list.map((x) => x.name)).toEqual(["Beta", "Alpha"]);
  });

  it("exclut un client archivé", async () => {
    const a = await seed(f.workspaceA, proA1, "Alpha");
    const b = await seed(f.workspaceA, proA1, "Beta", { archivedAt: at(0) });
    await task(a, 1);
    await task(b, 40);

    const list = await db.asUser(f.userA, (tx) =>
      listRecentClients(f.workspaceA, tx),
    );

    expect(list.map((x) => x.name)).toEqual(["Alpha"]);
  });

  it("garde cinq clients au plus, tous espaces pro confondus", async () => {
    for (let i = 0; i < 7; i += 1) {
      const context = i % 2 === 0 ? proA1 : proA2;
      const id = await seed(f.workspaceA, context, `Client ${i}`);
      await insertClientTask(owner, {
        workspaceId: f.workspaceA,
        userId: f.userA,
        contextId: context,
        clientId: id,
        createdAt: at(i),
      });
    }

    const list = await db.asUser(f.userA, (tx) =>
      listRecentClients(f.workspaceA, tx),
    );

    expect(list.map((x) => x.name)).toEqual([
      "Client 6",
      "Client 5",
      "Client 4",
      "Client 3",
      "Client 2",
    ]);
  });

  it("isolation : B ne voit aucun client récent de A, ni en visant le workspace A", async () => {
    const a = await seed(f.workspaceA, proA1, "Alpha");
    await task(a, 1);
    const beta = await seed(f.workspaceB, f.contextB, "Beta");
    await insertClientTask(owner, {
      workspaceId: f.workspaceB,
      userId: f.userB,
      contextId: f.contextB,
      clientId: beta,
      createdAt: at(2),
    });

    const own = await db.asUser(f.userB, (tx) =>
      listRecentClients(f.workspaceB, tx),
    );
    const foreign = await db.asUser(f.userB, (tx) =>
      listRecentClients(f.workspaceA, tx),
    );

    expect(own.map((x) => x.name)).toEqual(["Beta"]);
    expect(foreign).toEqual([]);
  });
});

describe("countOpenTasksByClient", () => {
  it("compte les tâches ouvertes par client, sans la corbeille ni les tâches terminées, et jamais celles d'un autre workspace", async () => {
    const a = await seed(f.workspaceA, proA1, "Alpha");
    const b = await seed(f.workspaceA, proA1, "Beta");
    const make = (clientId: string, trashed = false) =>
      insertClientTask(owner, {
        workspaceId: f.workspaceA,
        userId: f.userA,
        contextId: proA1,
        clientId,
        createdAt: at(1),
        trashed,
      });
    await make(a);
    await make(a);
    await make(a, true);
    const done = await make(a);
    await owner.query(
      "update tasks set status_category = 'completed' where id = $1",
      [done],
    );
    await make(b);
    // Le workspace B a un client et deux tâches ouvertes : A ne les compte pas.
    const foreign = await seed(f.workspaceB, f.contextB, "Omega");
    for (const minutes of [1, 2]) {
      await insertClientTask(owner, {
        workspaceId: f.workspaceB,
        userId: f.userB,
        contextId: f.contextB,
        clientId: foreign,
        createdAt: at(minutes),
      });
    }

    const counts = await db.asUser(f.userA, (tx) =>
      countOpenTasksByClient(f.workspaceA, tx),
    );
    const other = await db.asUser(f.userB, (tx) =>
      countOpenTasksByClient(f.workspaceB, tx),
    );

    expect(counts.get(a)).toBe(2);
    expect(counts.get(b)).toBe(1);
    expect(counts.has(foreign)).toBe(false);
    expect(other.get(foreign)).toBe(2);
    expect(other.has(a)).toBe(false);
  });
});
