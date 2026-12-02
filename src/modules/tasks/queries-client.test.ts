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
  insertProContext,
} from "../../../tests/factories/clients";
import {
  createOwnerPool,
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../../../tests/factories/core";
import { getTask, listBoard, listDueToday, listTasks } from "./queries";
import type { ListTasksFilter } from "./schemas";

// Client et catégorie en lecture et en filtre (tâche 9 de todo-pro) contre la branche Neon test : withUserDb
// réel en rôle app_backend, données posées par le propriétaire. Peu d'appels par cas (base éphémère de la CI
// environ cinq fois plus lente). Nettoyage : tâches, puis clients et catégories, puis la fixture.
// Jeu de données de A : HElo (Nexxia) avec les marques Gemology, Ouate et Origine ; Solo (Trustup) ; catégories
// SEO (Nexxia) et Support (Trustup). Une tâche par client, une sans client, une de Gemology à la corbeille.

vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "src/modules/tasks/queries-client.test.ts : DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = createOwnerPool(ownerUrl);
const db = createTestUserDb(backendUrl);
const f = newCoreFixture();
let nexxia = "";
let trustup = "";
const ids: Record<string, string> = {};
let position = 0;

const asA = <T>(fn: Parameters<typeof db.asUser<T>>[1]) =>
  db.asUser(f.userA, fn);
const list = (filter: ListTasksFilter) =>
  asA((tx) => listTasks(f.workspaceA, { side: "pro", ...filter }, tx));
const titles = async (filter: ListTasksFilter) =>
  (await list(filter)).tasks.map((t) => t.title).sort();

async function seedClient(
  workspace: string,
  context: string,
  name: string,
  opts: { parent?: string; archived?: boolean } = {},
): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into clients (workspace_id, context_id, name, parent_id, archived_at)
     values ($1, $2, $3, $4, $5) returning id`,
    [
      workspace,
      context,
      name,
      opts.parent ?? null,
      opts.archived ? new Date() : null,
    ],
  );
  return rows[0]!.id;
}

async function seedCategory(
  workspace: string,
  context: string,
  name: string,
  opts: { archived?: boolean } = {},
): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into task_categories (workspace_id, context_id, name, position, archived_at)
     values ($1, $2, $3, $4, $5) returning id`,
    [workspace, context, name, position++, opts.archived ? new Date() : null],
  );
  return rows[0]!.id;
}

async function seedTask(opts: {
  workspace?: string;
  context: string;
  user?: string;
  title: string;
  client?: string | null;
  category?: string | null;
  trashed?: boolean;
  dueDate?: string;
}): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into tasks (workspace_id, side, context_id, client_id, category_id, title, origin, created_by, deleted_at, due_date)
     values ($1, 'pro', $2, $3, $4, $5, 'app', $6, $7, $8) returning id`,
    [
      opts.workspace ?? f.workspaceA,
      opts.context,
      opts.client ?? null,
      opts.category ?? null,
      opts.title,
      opts.user ?? f.userA,
      opts.trashed ? new Date() : null,
      opts.dueDate ?? null,
    ],
  );
  return rows[0]!.id;
}

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  nexxia = await insertProContext(owner, f.workspaceA, `pro-A1-${f.run}`);
  trustup = await insertProContext(owner, f.workspaceA, `pro-A2-${f.run}`);
});

beforeEach(async () => {
  await deleteTasksOfFixture(owner, f);
  await deleteClientsFixture(owner, f);
  position = 0;
  ids.helo = await seedClient(f.workspaceA, nexxia, "HElo Cosmetics");
  ids.gemology = await seedClient(f.workspaceA, nexxia, "Gemology", {
    parent: ids.helo,
  });
  ids.ouate = await seedClient(f.workspaceA, nexxia, "Ouate", {
    parent: ids.helo,
  });
  ids.origine = await seedClient(f.workspaceA, nexxia, "Origine", {
    parent: ids.helo,
  });
  ids.solo = await seedClient(f.workspaceA, trustup, "Solo");
  ids.seo = await seedCategory(f.workspaceA, nexxia, "SEO");
  ids.support = await seedCategory(f.workspaceA, trustup, "Support");
  await seedTask({ context: nexxia, title: "t-helo", client: ids.helo });
  await seedTask({
    context: nexxia,
    title: "t-gemology",
    client: ids.gemology,
    category: ids.seo,
  });
  await seedTask({ context: nexxia, title: "t-ouate", client: ids.ouate });
  await seedTask({ context: nexxia, title: "t-origine", client: ids.origine });
  await seedTask({
    context: trustup,
    title: "t-solo",
    client: ids.solo,
    category: ids.support,
  });
  await seedTask({ context: nexxia, title: "t-none" });
  await seedTask({
    context: nexxia,
    title: "t-trashed",
    client: ids.gemology,
    trashed: true,
  });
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

describe("filtre par client", () => {
  it("un parent inclut ses trois marques", async () => {
    expect(await titles({ clientId: ids.helo })).toEqual([
      "t-gemology",
      "t-helo",
      "t-origine",
      "t-ouate",
    ]);
  });

  it("une marque archivée garde sa tâche dans le filtre du parent actif", async () => {
    await owner.query("update clients set archived_at = now() where id = $1", [
      ids.ouate,
    ]);

    expect(await titles({ clientId: ids.helo })).toContain("t-ouate");
  });

  it("une marque ne montre qu'elle, sans la tâche à la corbeille", async () => {
    expect(await titles({ clientId: ids.gemology })).toEqual(["t-gemology"]);
  });

  it("none ne garde que les tâches sans client", async () => {
    expect(await titles({ clientId: "none" })).toEqual(["t-none"]);
  });

  it("l'identifiant en majuscules est reconnu", async () => {
    expect(await titles({ clientId: ids.gemology!.toUpperCase() })).toEqual([
      "t-gemology",
    ]);
  });

  it("le tableau applique le même filtre", async () => {
    const board = await asA((tx) =>
      listBoard(f.workspaceA, { side: "pro", clientId: ids.helo }, tx),
    );

    const names = board.columns.flatMap((c) => c.tasks.map((t) => t.title));
    expect(names.sort()).toEqual([
      "t-gemology",
      "t-helo",
      "t-origine",
      "t-ouate",
    ]);
    expect(board.columns.find((c) => c.category === "unstarted")?.total).toBe(
      4,
    );
  });
});

describe("filtre par catégorie", () => {
  it("garde les tâches de la catégorie", async () => {
    expect(await titles({ categoryId: ids.seo })).toEqual(["t-gemology"]);
  });

  it("none ne garde que les tâches sans catégorie", async () => {
    expect(await titles({ categoryId: "none" })).toEqual([
      "t-helo",
      "t-none",
      "t-origine",
      "t-ouate",
    ]);
  });

  it("client et catégorie se combinent", async () => {
    expect(await titles({ clientId: ids.helo, categoryId: ids.seo })).toEqual([
      "t-gemology",
    ]);
  });

  it("le tableau filtre par catégorie", async () => {
    const board = await asA((tx) =>
      listBoard(f.workspaceA, { side: "pro", categoryId: ids.support }, tx),
    );

    expect(board.columns.flatMap((c) => c.tasks.map((t) => t.title))).toEqual([
      "t-solo",
    ]);
  });
});

describe("identifiant de filtre ignoré, sans erreur", () => {
  const everything = [
    "t-gemology",
    "t-helo",
    "t-none",
    "t-origine",
    "t-ouate",
    "t-solo",
  ];

  it("client inconnu", async () => {
    expect(
      await titles({ clientId: "7c8d9e0f-1a2b-4c3d-9e4f-5a6b7c8d9e0f" }),
    ).toEqual(everything);
  });

  it("client archivé", async () => {
    await owner.query("update clients set archived_at = now() where id = $1", [
      ids.solo,
    ]);

    expect(await titles({ clientId: ids.solo })).toEqual(everything);
  });

  it("catégorie archivée", async () => {
    await owner.query(
      "update task_categories set archived_at = now() where id = $1",
      [ids.seo],
    );

    expect(await titles({ categoryId: ids.seo })).toEqual(everything);
  });

  it("client d'un autre espace que le filtre d'espace", async () => {
    expect(await titles({ clientId: ids.solo, contextId: nexxia })).toEqual(
      everything.filter((t) => t !== "t-solo"),
    );
  });

  it("parent archivé", async () => {
    await owner.query("update clients set archived_at = now() where id = $1", [
      ids.helo,
    ]);

    expect(await titles({ clientId: ids.helo })).toEqual(everything);
  });

  it("client du même espace que le filtre d'espace, uuid en majuscules : appliqué", async () => {
    expect(
      await titles({
        clientId: ids.solo,
        contextId: trustup!.toUpperCase(),
      }),
    ).toEqual(["t-solo"]);
  });

  it("client du même espace que le filtre d'espace : appliqué", async () => {
    expect(await titles({ clientId: ids.solo, contextId: trustup })).toEqual([
      "t-solo",
    ]);
  });

  it("catégorie d'un autre espace que le filtre d'espace", async () => {
    expect(
      await titles({ categoryId: ids.support, contextId: nexxia }),
    ).toEqual(everything.filter((t) => t !== "t-solo"));
  });

  it("client et catégorie d'un autre workspace : rien de B, filtre ignoré", async () => {
    const clientB = await seedClient(f.workspaceB, f.contextB, "Client de B");
    const categoryB = await seedCategory(f.workspaceB, f.contextB, "Cat de B");
    await seedTask({
      workspace: f.workspaceB,
      context: f.contextB,
      user: f.userB,
      title: "t-de-b",
      client: clientB,
      category: categoryB,
    });

    const result = await titles({ clientId: clientB, categoryId: categoryB });

    expect(result).toEqual(everything);
  });
});

describe("lecture du client et de la catégorie sur chaque tâche", () => {
  it("la liste porte client, marque avec parentName, catégorie, ou null", async () => {
    const byTitle = new Map(
      (await list({})).tasks.map((t) => [t.title, t] as const),
    );

    expect(byTitle.get("t-helo")?.client).toEqual({
      id: ids.helo,
      name: "HElo Cosmetics",
      parentName: null,
      archived: false,
    });
    expect(byTitle.get("t-gemology")?.client).toEqual({
      id: ids.gemology,
      name: "Gemology",
      parentName: "HElo Cosmetics",
      archived: false,
    });
    expect(byTitle.get("t-gemology")?.category).toEqual({
      id: ids.seo,
      name: "SEO",
      archived: false,
    });
    expect(byTitle.get("t-none")?.client).toBeNull();
    expect(byTitle.get("t-none")?.category).toBeNull();
  });

  it("un client archivé reste affiché sur ses tâches", async () => {
    await owner.query("update clients set archived_at = now() where id = $1", [
      ids.solo,
    ]);

    const task = (await list({})).tasks.find((t) => t.title === "t-solo");

    expect(task?.client).toMatchObject({ name: "Solo", archived: true });
  });

  it("le détail porte client et catégorie de la tâche et de ses sous-tâches", async () => {
    const parent = await seedTask({
      context: nexxia,
      title: "parente",
      client: ids.gemology,
      category: ids.seo,
    });
    await owner.query(
      `insert into tasks (workspace_id, side, context_id, client_id, parent_id, title, origin, created_by)
       values ($1, 'pro', $2, $3, $4, 'sous-tâche', 'app', $5)`,
      [f.workspaceA, nexxia, ids.gemology, parent, f.userA],
    );

    const detail = await asA((tx) => getTask(f.workspaceA, parent, tx));

    expect(detail?.client?.parentName).toBe("HElo Cosmetics");
    expect(detail?.category?.name).toBe("SEO");
    expect(detail?.subtasks[0]?.client?.name).toBe("Gemology");
    expect(detail?.subtasks[0]?.category).toBeNull();
  });

  it("le tableau porte client et catégorie sur les cartes", async () => {
    const board = await asA((tx) =>
      listBoard(f.workspaceA, { side: "pro" }, tx),
    );

    const card = board.columns
      .flatMap((c) => c.tasks)
      .find((t) => t.title === "t-gemology");
    expect(card?.client?.name).toBe("Gemology");
    expect(card?.category?.name).toBe("SEO");
  });

  it("listDueToday porte client et catégorie", async () => {
    await seedTask({
      context: nexxia,
      title: "due",
      client: ids.ouate,
      category: ids.seo,
      dueDate: "2026-12-01",
    });

    const due = await asA((tx) => listDueToday(f.workspaceA, "2026-12-02", tx));

    expect(due.map((t) => [t.client?.name, t.category?.name])).toEqual([
      ["Ouate", "SEO"],
    ]);
  });
});
