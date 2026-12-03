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
import { TaskError, type TaskErrorCode } from "./errors";
import { createTask, setTaskParent, updateTask } from "./mutations";

// Client et catégorie en écriture sur les tâches (tâche 8 de todo-pro) contre la branche Neon test : withUserDb
// réel en rôle app_backend, données posées et relues par le propriétaire. Peu d'appels par cas : la base
// éphémère de la CI est environ cinq fois plus lente. Nettoyage : tâches, puis clients et catégories, puis
// la fixture (FK tasks_client_fk et tasks_category_fk).

vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "src/modules/tasks/mutations-client.test.ts : DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = createOwnerPool(ownerUrl);
const db = createTestUserDb(backendUrl);
const f = newCoreFixture();
// Deux espaces Pro de A (Nexxia, Trustup dans le scénario) ; contextA (privé) et contextB (pro, workspace B).
let nexxia = "";
let trustup = "";
const nexxiaName = `pro-A1-${f.run}`;
const trustupName = `pro-A2-${f.run}`;
let position = 0;

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  nexxia = await insertProContext(owner, f.workspaceA, nexxiaName);
  trustup = await insertProContext(owner, f.workspaceA, trustupName);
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

function asA<T>(fn: Parameters<typeof db.asUser<T>>[1]): Promise<T> {
  return db.asUser(f.userA, fn);
}

async function codeOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    return error instanceof TaskError ? error.code : "autre erreur";
  }
}

async function expectCode(promise: Promise<unknown>, code: TaskErrorCode) {
  expect(await codeOf(promise)).toBe(code);
}

async function seedClient(
  context: string,
  name: string,
  opts: { archived?: boolean } = {},
): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into clients (workspace_id, context_id, name, archived_at)
     values ($1, $2, $3, $4) returning id`,
    [f.workspaceA, context, name, opts.archived ? new Date() : null],
  );
  return rows[0]!.id;
}

async function seedCategory(
  context: string,
  name: string,
  opts: { archived?: boolean } = {},
): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into task_categories (workspace_id, context_id, name, position, archived_at)
     values ($1, $2, $3, $4, $5) returning id`,
    [
      f.workspaceA,
      context,
      name,
      position++,
      opts.archived ? new Date() : null,
    ],
  );
  return rows[0]!.id;
}

/** Tâche pro de A posée par le propriétaire ; `updated_at` remis à vide pour voir toute réécriture. */
async function seedTask(opts: {
  context: string | null;
  side?: "private" | "pro";
  client?: string | null;
  category?: string | null;
  parent?: string | null;
}): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into tasks (workspace_id, side, context_id, client_id, category_id, parent_id, title, origin, created_by)
     values ($1, $2, $3, $4, $5, $6, 'Tâche de test', 'app', $7) returning id`,
    [
      f.workspaceA,
      opts.side ?? "pro",
      opts.context,
      opts.client ?? null,
      opts.category ?? null,
      opts.parent ?? null,
      f.userA,
    ],
  );
  const id = rows[0]!.id;
  await owner.query("update tasks set updated_at = null where id = $1", [id]);
  return id;
}

type Row = {
  side: string;
  context_id: string | null;
  client_id: string | null;
  category_id: string | null;
  updated_at: string | null;
};

async function row(id: string): Promise<Row> {
  const { rows } = await owner.query<Row>(
    `select side, context_id, client_id, category_id, updated_at::text
     from tasks where id = $1`,
    [id],
  );
  return rows[0]!;
}

function update(input: Parameters<typeof updateTask>[1]) {
  return asA((tx) => updateTask(f.workspaceA, input, tx));
}

function create(input: Parameters<typeof createTask>[1]) {
  return asA((tx) => createTask(f.workspaceA, input, "app", tx));
}

/** « Tâche Nexxia SEO avec deux sous-tâches » : la parente a SEO, la première sous-tâche Support. */
async function seoFamily() {
  const seo = await seedCategory(nexxia, "SEO");
  const support = await seedCategory(nexxia, "Support");
  const parent = await seedTask({ context: nexxia, category: seo });
  const sub1 = await seedTask({
    context: nexxia,
    category: support,
    parent,
  });
  const sub2 = await seedTask({ context: nexxia, parent });
  return { parent, sub1, sub2, seo, support };
}

describe("updateTask : client d'un autre espace", () => {
  it("la tâche et ses sous-tâches passent dans l'espace et chez le client, catégories vidées", async () => {
    const { parent, sub1, sub2 } = await seoFamily();
    const trustupClient = await seedClient(trustup, "Trustup Corp");

    await update({ taskId: parent, clientId: trustupClient });

    for (const id of [parent, sub1, sub2]) {
      expect(await row(id)).toMatchObject({
        side: "pro",
        context_id: trustup,
        client_id: trustupClient,
        category_id: null,
      });
    }
  });

  it("annonce categoryCleared quand une catégorie a été vidée", async () => {
    const { parent } = await seoFamily();
    const trustupClient = await seedClient(trustup, "Trustup Corp");

    const result = await update({ taskId: parent, clientId: trustupClient });

    expect(result.categoryCleared).toBe(true);
  });

  it("n'annonce pas categoryCleared quand aucune catégorie n'existait", async () => {
    const parent = await seedTask({ context: nexxia });
    const trustupClient = await seedClient(trustup, "Trustup Corp");

    const result = await update({ taskId: parent, clientId: trustupClient });

    expect(result.categoryCleared).toBeUndefined();
    expect((await row(parent)).context_id).toBe(trustup);
  });

  it("refuse avec context Nexxia : client_context_mismatch, rien ne change", async () => {
    const { parent, sub1, sub2 } = await seoFamily();
    const trustupClient = await seedClient(trustup, "Trustup Corp");
    const before = await Promise.all([parent, sub1, sub2].map(row));

    await expectCode(
      update({ taskId: parent, clientId: trustupClient, context: nexxiaName }),
      "client_context_mismatch",
    );

    expect(await Promise.all([parent, sub1, sub2].map(row))).toEqual(before);
  });

  it("accepte context égal à l'espace du client", async () => {
    const { parent } = await seoFamily();
    const trustupClient = await seedClient(trustup, "Trustup Corp");

    await update({
      taskId: parent,
      clientId: trustupClient,
      context: trustupName,
    });

    expect(await row(parent)).toMatchObject({
      context_id: trustup,
      client_id: trustupClient,
    });
  });

  it("garde la catégorie fournie pour le nouvel espace sur la parente seulement", async () => {
    const { parent, sub1 } = await seoFamily();
    const trustupClient = await seedClient(trustup, "Trustup Corp");
    const ticketing = await seedCategory(trustup, "Ticketing");

    await update({
      taskId: parent,
      clientId: trustupClient,
      categoryId: ticketing,
    });

    expect((await row(parent)).category_id).toBe(ticketing);
    expect((await row(sub1)).category_id).toBeNull();
  });
});

describe("updateTask : changement d'espace et retrait du client", () => {
  it("vide client et catégories partout quand l'espace change sans client ni catégorie", async () => {
    const { parent, sub1, sub2 } = await seoFamily();
    const brand = await seedClient(nexxia, "Gemology");
    await owner.query("update tasks set client_id = $1 where id = any($2)", [
      brand,
      [parent, sub1, sub2],
    ]);

    await update({ taskId: parent, context: trustupName });

    for (const id of [parent, sub1, sub2]) {
      expect(await row(id)).toMatchObject({
        context_id: trustup,
        client_id: null,
        category_id: null,
      });
    }
  });

  it("vide le client de la famille avec clientId null, l'espace et les catégories restent", async () => {
    const { parent, sub1, seo, support } = await seoFamily();
    const brand = await seedClient(nexxia, "Gemology");
    await owner.query("update tasks set client_id = $1 where id = any($2)", [
      brand,
      [parent, sub1],
    ]);

    await update({ taskId: parent, clientId: null });

    expect(await row(parent)).toMatchObject({
      context_id: nexxia,
      client_id: null,
      category_id: seo,
    });
    expect(await row(sub1)).toMatchObject({
      client_id: null,
      category_id: support,
    });
  });

  it("pose le client du même espace sans toucher aux catégories, sur la famille", async () => {
    const { parent, sub1, seo, support } = await seoFamily();
    const brand = await seedClient(nexxia, "Gemology");

    const result = await update({ taskId: parent, clientId: brand });

    expect(await row(parent)).toMatchObject({
      client_id: brand,
      category_id: seo,
    });
    expect(await row(sub1)).toMatchObject({
      client_id: brand,
      category_id: support,
    });
    expect(result.categoryCleared).toBeUndefined();
  });

  it("change la catégorie seule : une ligne écrite, sous-tâches intactes", async () => {
    const { parent, sub1, support } = await seoFamily();
    const before = await row(sub1);

    await update({ taskId: parent, categoryId: support });

    expect((await row(parent)).category_id).toBe(support);
    expect(await row(sub1)).toEqual(before);
  });
});

describe("updateTask : sous-tâche", () => {
  it("refuse clientId sur une sous-tâche : subtask_follows_parent", async () => {
    const { sub1 } = await seoFamily();
    const brand = await seedClient(nexxia, "Gemology");

    await expectCode(
      update({ taskId: sub1, clientId: brand }),
      "subtask_follows_parent",
    );
  });

  it("accepte une catégorie de l'espace sur une sous-tâche", async () => {
    const { sub2 } = await seoFamily();
    const admin = await seedCategory(nexxia, "Admin");

    await update({ taskId: sub2, categoryId: admin });

    expect((await row(sub2)).category_id).toBe(admin);
  });
});

describe("updateTask : archivés et catégorie hors espace", () => {
  it("refuse un client archivé : client_archived", async () => {
    const parent = await seedTask({ context: nexxia });
    const archived = await seedClient(nexxia, "Ancien", { archived: true });

    await expectCode(
      update({ taskId: parent, clientId: archived }),
      "client_archived",
    );
  });

  it("refuse un client absent : client_not_found", async () => {
    const parent = await seedTask({ context: nexxia });

    await expectCode(
      update({
        taskId: parent,
        clientId: "00000000-0000-4000-8000-000000000000",
      }),
      "client_not_found",
    );
  });

  it("refuse une catégorie archivée : category_archived", async () => {
    const parent = await seedTask({ context: nexxia });
    const archived = await seedCategory(nexxia, "Vieille", { archived: true });

    await expectCode(
      update({ taskId: parent, categoryId: archived }),
      "category_archived",
    );
  });

  it("refuse une catégorie d'un autre espace : category_context_mismatch", async () => {
    const parent = await seedTask({ context: nexxia });
    const other = await seedCategory(trustup, "Ticketing");

    await expectCode(
      update({ taskId: parent, categoryId: other }),
      "category_context_mismatch",
    );
    expect((await row(parent)).category_id).toBeNull();
  });

  it("refuse une catégorie sur une tâche sans espace : category_context_mismatch", async () => {
    const parent = await seedTask({ context: null });
    const cat = await seedCategory(nexxia, "SEO");

    await expectCode(
      update({ taskId: parent, categoryId: cat }),
      "category_context_mismatch",
    );
  });
});

describe("createTask : client et catégorie", () => {
  it("un client fixe le côté pro et l'espace du client", async () => {
    const trustupClient = await seedClient(trustup, "Trustup Corp");

    const task = await create({ title: "Relancer", clientId: trustupClient });

    expect(await row(task.id)).toMatchObject({
      side: "pro",
      context_id: trustup,
      client_id: trustupClient,
    });
  });

  it("refuse context différent de l'espace du client : client_context_mismatch", async () => {
    const trustupClient = await seedClient(trustup, "Trustup Corp");

    await expectCode(
      create({
        title: "Relancer",
        clientId: trustupClient,
        context: nexxiaName,
      }),
      "client_context_mismatch",
    );
  });

  it("refuse side private avec un client : client_context_mismatch", async () => {
    const trustupClient = await seedClient(trustup, "Trustup Corp");

    await expectCode(
      create({ title: "Relancer", clientId: trustupClient, side: "private" }),
      "client_context_mismatch",
    );
  });

  it("refuse un client archivé : client_archived", async () => {
    const archived = await seedClient(nexxia, "Ancien", { archived: true });

    await expectCode(
      create({ title: "Relancer", clientId: archived }),
      "client_archived",
    );
  });

  it("pose une catégorie de l'espace du client", async () => {
    const brand = await seedClient(nexxia, "Gemology");
    const seo = await seedCategory(nexxia, "SEO");

    const task = await create({
      title: "Balises",
      clientId: brand,
      categoryId: seo,
    });

    expect(await row(task.id)).toMatchObject({
      client_id: brand,
      category_id: seo,
    });
  });

  it("refuse une catégorie d'un autre espace que celui du client : category_context_mismatch", async () => {
    const brand = await seedClient(nexxia, "Gemology");
    const other = await seedCategory(trustup, "Ticketing");

    await expectCode(
      create({ title: "Balises", clientId: brand, categoryId: other }),
      "category_context_mismatch",
    );
  });

  it("refuse une catégorie archivée : category_archived", async () => {
    const archived = await seedCategory(nexxia, "Vieille", { archived: true });

    await expectCode(
      create({ title: "Balises", context: nexxiaName, categoryId: archived }),
      "category_archived",
    );
  });

  it("une sous-tâche sous une parente Gemology hérite du client, pas de la catégorie", async () => {
    const brand = await seedClient(nexxia, "Gemology");
    const seo = await seedCategory(nexxia, "SEO");
    const parent = await seedTask({
      context: nexxia,
      client: brand,
      category: seo,
    });

    const sub = await create({ title: "Sous-tâche", parentId: parent });

    expect(await row(sub.id)).toMatchObject({
      context_id: nexxia,
      client_id: brand,
      category_id: null,
    });
  });

  it("refuse clientId sur une sous-tâche : subtask_follows_parent", async () => {
    const brand = await seedClient(nexxia, "Gemology");
    const parent = await seedTask({ context: nexxia });

    await expectCode(
      create({ title: "Sous-tâche", parentId: parent, clientId: brand }),
      "subtask_follows_parent",
    );
  });

  it("garde le client d'une parente archivée depuis, pour sa sous-tâche (hérité, pas posé)", async () => {
    const brand = await seedClient(nexxia, "Gemology");
    const parent = await seedTask({ context: nexxia, client: brand });
    await owner.query("update clients set archived_at = now() where id = $1", [
      brand,
    ]);

    const sub = await create({ title: "Sous-tâche", parentId: parent });

    expect((await row(sub.id)).client_id).toBe(brand);
  });
});

describe("setTaskParent : client et catégorie", () => {
  function attach(taskId: string, parentId: string) {
    return asA((tx) => setTaskParent(f.workspaceA, { taskId, parentId }, tx));
  }

  it("donne le client de la parente, catégorie gardée dans le même espace", async () => {
    const brand = await seedClient(nexxia, "Gemology");
    const seo = await seedCategory(nexxia, "SEO");
    const parent = await seedTask({ context: nexxia, client: brand });
    const task = await seedTask({ context: nexxia, category: seo });

    await attach(task, parent);

    expect(await row(task)).toMatchObject({
      client_id: brand,
      category_id: seo,
    });
  });

  it("vide la catégorie et prend le client quand l'espace change", async () => {
    const trustupClient = await seedClient(trustup, "Trustup Corp");
    const seo = await seedCategory(nexxia, "SEO");
    const parent = await seedTask({ context: trustup, client: trustupClient });
    const task = await seedTask({ context: nexxia, category: seo });

    await attach(task, parent);

    expect(await row(task)).toMatchObject({
      context_id: trustup,
      client_id: trustupClient,
      category_id: null,
    });
  });

  it("retire le client de la tâche quand la parente n'en a pas", async () => {
    const brand = await seedClient(nexxia, "Gemology");
    const parent = await seedTask({ context: nexxia });
    const task = await seedTask({ context: nexxia, client: brand });

    await attach(task, parent);

    expect((await row(task)).client_id).toBeNull();
  });
});

describe("isolation entre workspaces", () => {
  /** Client ou catégorie du workspace B, posés par le propriétaire (contextB est un espace pro de B). */
  async function seedOfB() {
    const client = await owner.query<{ id: string }>(
      `insert into clients (workspace_id, context_id, name) values ($1, $2, $3) returning id`,
      [f.workspaceB, f.contextB, "Client de B"],
    );
    const category = await owner.query<{ id: string }>(
      `insert into task_categories (workspace_id, context_id, name, position)
       values ($1, $2, 'Catégorie de B', 0) returning id`,
      [f.workspaceB, f.contextB],
    );
    return { client: client.rows[0]!.id, category: category.rows[0]!.id };
  }

  it("refuse le client de B sur une tâche de A : client_not_found, rien d'écrit", async () => {
    const { client } = await seedOfB();
    const parent = await seedTask({ context: nexxia });
    const before = await row(parent);

    await expectCode(
      update({ taskId: parent, clientId: client }),
      "client_not_found",
    );
    await expectCode(
      create({ title: "Relancer", clientId: client }),
      "client_not_found",
    );

    expect(await row(parent)).toEqual(before);
  });

  it("refuse la catégorie de B sur une tâche de A : category_not_found", async () => {
    const { category } = await seedOfB();
    const parent = await seedTask({ context: nexxia });

    await expectCode(
      update({ taskId: parent, categoryId: category }),
      "category_not_found",
    );
    await expectCode(
      create({ title: "Balises", context: nexxiaName, categoryId: category }),
      "category_not_found",
    );

    expect((await row(parent)).category_id).toBeNull();
  });
});
