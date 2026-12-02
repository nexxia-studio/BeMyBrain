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

import { ClientsError } from "./errors";
import { createClient, renameClient } from "./mutations";

describe("createClient", () => {
  it("crée HElo Cosmetics puis Gemology sous lui, dans l'espace du parent", async () => {
    const helo = await db.asUser(f.userA, (tx) =>
      createClient(
        f.workspaceA,
        { name: "HElo Cosmetics", contextId: proA1 },
        tx,
      ),
    );
    const gemology = await db.asUser(f.userA, (tx) =>
      createClient(f.workspaceA, { name: "Gemology", parentId: helo.id }, tx),
    );

    expect(helo).toMatchObject({
      name: "HElo Cosmetics",
      contextId: proA1,
      parentId: null,
      archived: false,
    });
    expect(gemology).toMatchObject({
      name: "Gemology",
      contextId: proA1,
      parentId: helo.id,
    });
  });

  it("nettoie le nom saisi (espaces repliés)", async () => {
    const created = await db.asUser(f.userA, (tx) =>
      createClient(
        f.workspaceA,
        { name: "  Ouate   France ", contextId: proA1 },
        tx,
      ),
    );

    expect(created.name).toBe("Ouate France");
  });

  it("refuse un nom vide, trop long ou un champ inconnu", async () => {
    const tooLong = "x".repeat(81);

    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          createClient(f.workspaceA, { name: "   ", contextId: proA1 }, tx),
        ),
      ),
    ).toBe("invalid_params");
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          createClient(f.workspaceA, { name: tooLong, contextId: proA1 }, tx),
        ),
      ),
    ).toBe("name_too_long");
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          createClient(
            f.workspaceA,
            {
              name: "Zed",
              contextId: proA1,
              workspaceId: f.workspaceB,
            } as never,
            tx,
          ),
        ),
      ),
    ).toBe("invalid_params");
  });

  it("refuse un espace Privé et un espace inconnu", async () => {
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          createClient(
            f.workspaceA,
            { name: "Zed", contextId: f.contextA },
            tx,
          ),
        ),
      ),
    ).toBe("client_private_context");
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          createClient(
            f.workspaceA,
            { name: "Zed", contextId: f.contextB },
            tx,
          ),
        ),
      ),
    ).toBe("context_not_found");
  });
});

describe("createClient : nom pris", () => {
  it("Gemology archivé puis créer gemology : client_name_taken avec archived et id", async () => {
    const archivedId = await seed(f.workspaceA, proA1, "Gemology", {
      archived: true,
    });

    const error = await db
      .asUser(f.userA, (tx) =>
        createClient(f.workspaceA, { name: "gemology", contextId: proA1 }, tx),
      )
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ClientsError);
    expect(error).toMatchObject({
      code: "client_name_taken",
      archived: true,
      id: archivedId,
    });
  });

  it("nom d'un client actif, sans accents ni casse, même dans un autre espace : client_name_taken sans id", async () => {
    await seed(f.workspaceA, proA1, "Gémology");

    const error = await db
      .asUser(f.userA, (tx) =>
        createClient(f.workspaceA, { name: "GEMOLOGY", contextId: proA2 }, tx),
      )
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ClientsError);
    expect(error).toMatchObject({ code: "client_name_taken", archived: false });
    expect((error as ClientsError).id).toBeUndefined();
  });

  it("le message d'erreur ne contient pas le nom reçu", async () => {
    await seed(f.workspaceA, proA1, "Zorglub Industries");

    const error = (await db
      .asUser(f.userA, (tx) =>
        createClient(
          f.workspaceA,
          { name: "zorglub industries", contextId: proA1 },
          tx,
        ),
      )
      .catch((e: unknown) => e)) as ClientsError;

    expect(error.message.toLowerCase()).not.toContain("zorglub");
    expect(
      JSON.stringify({ ...error, message: error.message }).toLowerCase(),
    ).not.toContain("zorglub");
  });
});

describe("createClient : marques", () => {
  it("parent d'un autre espace : client_context_mismatch", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        createClient(
          f.workspaceA,
          { name: "Gemology", parentId: helo, contextId: proA2 },
          tx,
        ),
      ),
    );

    expect(code).toBe("client_context_mismatch");
  });

  it("marque d'une marque : client_depth", async () => {
    const helo = await seed(f.workspaceA, proA1, "HElo Cosmetics");
    const gemology = await seed(f.workspaceA, proA1, "Gemology", {
      parent: helo,
    });

    const code = await codeOf(
      db.asUser(f.userA, (tx) =>
        createClient(
          f.workspaceA,
          { name: "Sous-marque", parentId: gemology },
          tx,
        ),
      ),
    );

    expect(code).toBe("client_depth");
  });

  it("parent archivé : client_parent_archived ; parent inconnu : client_not_found", async () => {
    const archived = await seed(f.workspaceA, proA1, "Ancien", {
      archived: true,
    });

    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          createClient(
            f.workspaceA,
            { name: "Marque", parentId: archived },
            tx,
          ),
        ),
      ),
    ).toBe("client_parent_archived");
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          createClient(
            f.workspaceA,
            { name: "Marque", parentId: f.contextA },
            tx,
          ),
        ),
      ),
    ).toBe("client_not_found");
  });
});

describe("renameClient", () => {
  it("renomme, et permet de changer la casse et les accents du même client", async () => {
    const id = await seed(f.workspaceA, proA1, "gemology");

    const renamed = await db.asUser(f.userA, (tx) =>
      renameClient(f.workspaceA, { id, name: "Gémology" }, tx),
    );

    expect(renamed).toMatchObject({ id, name: "Gémology" });
    const { rows } = await owner.query(
      "select name from clients where id = $1",
      [id],
    );
    expect(rows[0]).toEqual({ name: "Gémology" });
  });

  it("nom d'un autre client : client_name_taken ; client absent : client_not_found", async () => {
    const id = await seed(f.workspaceA, proA1, "Alpha");
    await seed(f.workspaceA, proA1, "Beta");

    const taken = await db
      .asUser(f.userA, (tx) =>
        renameClient(f.workspaceA, { id, name: "BETA" }, tx),
      )
      .catch((e: unknown) => e);

    expect(taken).toMatchObject({ code: "client_name_taken", archived: false });
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          renameClient(f.workspaceA, { id: f.contextA, name: "Gamma" }, tx),
        ),
      ),
    ).toBe("client_not_found");
  });
});
