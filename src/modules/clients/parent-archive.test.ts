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
import { errorTag } from "../../../tests/factories/error-tag";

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

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => errorTag(e),
  );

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

async function archivedOf(id: string): Promise<boolean> {
  const { rows } = await owner.query<{ a: boolean }>(
    "select archived_at is not null as a from clients where id = $1",
    [id],
  );
  return rows[0]!.a;
}

import { archiveClient, setClientParent, unarchiveClient } from "./mutations";

const T1 = new Date("2026-01-01T10:00:00Z");
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

describe("setClientParent", () => {
  it("rattache un client à un parent du même espace, puis le détache avec null", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    const gem = await seed(f.workspaceA, proA1, "Gemology");

    const attached = await db.asUser(f.userA, (tx) =>
      setClientParent(f.workspaceA, { id: gem, parentId: helo }, tx),
    );
    const detached = await db.asUser(f.userA, (tx) =>
      setClientParent(f.workspaceA, { id: gem, parentId: null }, tx),
    );

    expect(attached).toMatchObject({ id: gem, parentId: helo });
    expect(detached).toMatchObject({ id: gem, parentId: null });
  });

  it("refuse un client qui a déjà des marques : client_depth", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    await seed(f.workspaceA, proA1, "Gemology", { parent: helo });
    const other = await seed(f.workspaceA, proA1, "Alpha");

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        setClientParent(f.workspaceA, { id: helo, parentId: other }, tx),
      ),
    );

    expect(code).toBe("client_depth");
  });

  it("refuse un client qui n'a que des marques archivées : client_depth", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    await seed(f.workspaceA, proA1, "Ouate", { parent: helo, archivedAt: T1 });
    const other = await seed(f.workspaceA, proA1, "Alpha");

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        setClientParent(f.workspaceA, { id: helo, parentId: other }, tx),
      ),
    );

    expect(code).toBe("client_depth");
  });

  it("refuse un parent qui est lui-même une marque : client_depth", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    const gem = await seed(f.workspaceA, proA1, "Gemology", { parent: helo });
    const alpha = await seed(f.workspaceA, proA1, "Alpha");

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        setClientParent(f.workspaceA, { id: alpha, parentId: gem }, tx),
      ),
    );

    expect(code).toBe("client_depth");
  });

  it("refuse un parent d'un autre espace : client_context_mismatch", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    const alpha = await seed(f.workspaceA, proA2, "Alpha");

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        setClientParent(f.workspaceA, { id: alpha, parentId: helo }, tx),
      ),
    );

    expect(code).toBe("client_context_mismatch");
  });

  it("refuse un parent archivé : client_parent_archived", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics", {
      archivedAt: T1,
    });
    const alpha = await seed(f.workspaceA, proA1, "Alpha");

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        setClientParent(f.workspaceA, { id: alpha, parentId: helo }, tx),
      ),
    );

    expect(code).toBe("client_parent_archived");
  });

  it("refuse un client ou un parent inconnu, et un client son propre parent", async () => {
    const alpha = await seed(f.workspaceA, proA1, "Alpha");

    const noClient = await codeOf(
      db.asUser(f.userA, (tx) =>
        setClientParent(f.workspaceA, { id: UNKNOWN, parentId: null }, tx),
      ),
    );
    const noParent = await codeOf(
      db.asUser(f.userA, (tx) =>
        setClientParent(f.workspaceA, { id: alpha, parentId: UNKNOWN }, tx),
      ),
    );
    const self = await codeOf(
      db.asUser(f.userA, (tx) =>
        setClientParent(f.workspaceA, { id: alpha, parentId: alpha }, tx),
      ),
    );

    expect([noClient, noParent, self]).toEqual([
      "client_not_found",
      "client_not_found",
      "invalid_params",
    ]);
  });
});

describe("identifiants en majuscules", () => {
  it("refuse un client son propre parent même si l'id est en majuscules", async () => {
    const alpha = await seed(f.workspaceA, proA1, "Alpha");

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        setClientParent(
          f.workspaceA,
          { id: alpha, parentId: alpha.toUpperCase() },
          tx,
        ),
      ),
    );

    expect(code).toBe("invalid_params");
  });

  it("archive et désarchive avec un id en majuscules", async () => {
    const alpha = await seed(f.workspaceA, proA1, "Alpha");

    const archived = await db.asUser(f.userA, (tx) =>
      archiveClient(f.workspaceA, alpha.toUpperCase(), tx),
    );
    const restored = await db.asUser(f.userA, (tx) =>
      unarchiveClient(f.workspaceA, alpha.toUpperCase(), tx),
    );

    expect(archived).toMatchObject({ id: alpha, archived: true });
    expect(restored).toMatchObject({ id: alpha, archived: false });
  });
});

describe("archiveClient et unarchiveClient", () => {
  it("archiver HElo archive ses trois marques ; désarchiver les rend, sauf Ouate archivée avant", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    const gem = await seed(f.workspaceA, proA1, "Gemology", { parent: helo });
    const origine = await seed(f.workspaceA, proA1, "Origine", {
      parent: helo,
    });
    const ouate = await seed(f.workspaceA, proA1, "Ouate", {
      parent: helo,
      archivedAt: T1,
    });
    const all = [helo, gem, origine, ouate];

    const archived = await db.asUser(f.userA, (tx) =>
      archiveClient(f.workspaceA, helo, tx),
    );
    const { rows } = await owner.query<{ same: boolean }>(
      `select count(distinct archived_at) = 1 as same from clients where id = any($1)`,
      [[helo, gem, origine]],
    );
    const afterArchive = await Promise.all(all.map(archivedOf));
    const restored = await db.asUser(f.userA, (tx) =>
      unarchiveClient(f.workspaceA, helo, tx),
    );
    const afterRestore = await Promise.all(all.map(archivedOf));

    expect(archived).toMatchObject({ id: helo, archived: true });
    expect(rows[0]!.same).toBe(true);
    expect(afterArchive).toEqual([true, true, true, true]);
    expect(restored).toMatchObject({ id: helo, archived: false });
    expect(afterRestore).toEqual([false, false, false, true]);
  });

  it("archiver une marque n'archive ni son parent ni ses sœurs", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    const gem = await seed(f.workspaceA, proA1, "Gemology", { parent: helo });
    const origine = await seed(f.workspaceA, proA1, "Origine", {
      parent: helo,
    });

    await db.asUser(f.userA, (tx) => archiveClient(f.workspaceA, gem, tx));

    expect(await Promise.all([helo, gem, origine].map(archivedOf))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("désarchiver Gemology seule, parent archivé : client_parent_archived", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    const gem = await seed(f.workspaceA, proA1, "Gemology", { parent: helo });
    await db.asUser(f.userA, (tx) => archiveClient(f.workspaceA, helo, tx));

    const code = await codeOf(
      db.asUser(f.userA, (tx) => unarchiveClient(f.workspaceA, gem, tx)),
    );

    expect(code).toBe("client_parent_archived");
    expect(await archivedOf(gem)).toBe(true);
  });

  it("désarchiver une marque dont le parent est actif la rend ; répéter ne change rien", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    const gem = await seed(f.workspaceA, proA1, "Gemology", {
      parent: helo,
      archivedAt: T1,
    });

    const restored = await db.asUser(f.userA, (tx) =>
      unarchiveClient(f.workspaceA, gem, tx),
    );
    const again = await db.asUser(f.userA, (tx) =>
      unarchiveClient(f.workspaceA, gem, tx),
    );

    expect(restored).toMatchObject({ id: gem, archived: false });
    expect(again).toMatchObject({ id: gem, archived: false });
  });

  it("un client inconnu : client_not_found", async () => {
    const a = await codeOf(
      db.asUser(f.userA, (tx) => archiveClient(f.workspaceA, UNKNOWN, tx)),
    );
    const u = await codeOf(
      db.asUser(f.userA, (tx) => unarchiveClient(f.workspaceA, UNKNOWN, tx)),
    );

    expect([a, u]).toEqual(["client_not_found", "client_not_found"]);
  });
});

describe("isolation des écritures de parent et d'archivage entre deux workspaces", () => {
  it("B n'archive ni ne désarchive un client de A", async () => {
    const idA = await seed(f.workspaceA, proA1, "Gemology");
    const archivedA = await seed(f.workspaceA, proA1, "Origine", {
      archivedAt: T1,
    });

    const a = await codeOf(
      db.asUser(f.userB, (tx) => archiveClient(f.workspaceA, idA, tx)),
    );
    const u = await codeOf(
      db.asUser(f.userB, (tx) => unarchiveClient(f.workspaceA, archivedA, tx)),
    );
    const viaB = await codeOf(
      db.asUser(f.userB, (tx) => archiveClient(f.workspaceB, idA, tx)),
    );

    expect([a, u, viaB]).toEqual([
      "client_not_found",
      "client_not_found",
      "client_not_found",
    ]);
    expect(await archivedOf(idA)).toBe(false);
    expect(await archivedOf(archivedA)).toBe(true);
  });

  it("B ne détache pas un client de A et n'utilise pas un parent de A", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    const gem = await seed(f.workspaceA, proA1, "Gemology", { parent: helo });
    const beta = await seed(f.workspaceB, f.contextB, "Beta");

    const detach = await codeOf(
      db.asUser(f.userB, (tx) =>
        setClientParent(f.workspaceA, { id: gem, parentId: null }, tx),
      ),
    );
    const foreignParent = await codeOf(
      db.asUser(f.userB, (tx) =>
        setClientParent(f.workspaceB, { id: beta, parentId: helo }, tx),
      ),
    );

    expect(detach).toBe("client_not_found");
    expect(foreignParent).toBe("client_not_found");
    const { rows } = await owner.query(
      "select parent_id from clients where id = $1",
      [gem],
    );
    expect(rows[0]).toEqual({ parent_id: helo });
  });
});
