// @vitest-environment node
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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
  insertDualMember,
  newCoreFixture,
} from "../../../tests/factories/core";
import {
  insertTasks,
  insertTasksFixture,
  newTasksFixture,
} from "../../../tests/factories/tasks";
import { errorTag, rejectionTag } from "../../../tests/factories/error-tag";
import {
  deleteShoppingFixture,
  insertShoppingFixture,
  newShoppingFixture,
} from "../../../tests/factories/shopping";
import {
  deleteListsFixture,
  insertListsFixture,
  newListsFixture,
} from "../../../tests/factories/lists";
import { AISLE_KEYS } from "@/modules/shopping/aisles";
import { getUserTimeZone, todayIn } from "@/modules/core/time-zone";
import { keyBetween } from "@/modules/tasks/sort-key";

import { invokeAction, prepareAction, registry } from "./registry";

// Isolation du registre (constitution 5) contre la branche Neon test : withUserDb réel en rôle app_backend,
// actions du registre lancées pour un utilisateur avec le workspace d'un autre. Rien n'est lu ni écrit.

// Délai propre aux tests base de ce fichier : un `it` enchaîne jusqu'à une vingtaine d'allers-retours Neon
// séquentiels (8 actions + deux relectures d'état). Mesuré le 2026-11-19 : 1,7 s en local, ~4x en CI
// (branche éphémère), soit plus que les 5 s par défaut. 20 s laisse ~3x de marge sur le pire mesuré.
vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "src/modules/actions/isolation.test.ts : DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = createOwnerPool(ownerUrl);
const db = createTestUserDb(backendUrl);
const f = newCoreFixture();
const t = newTasksFixture();
const sh = newShoppingFixture();
const l = newListsFixture();
// En plus de la fixture partagée (laissée telle quelle pour les autres tests) : de quoi rendre non vides
// les lectures du jour et de la corbeille, des deux côtés.
const today = todayIn(getUserTimeZone(), new Date());
const extra = { dueTodayA: "", dueTodayB: "", trashedB: "" };
// Tableau, parente et relations (todo-kanban) : tâches à part, pour ne pas déranger les témoins ci-dessus.
// A est en privé, B en pro. `startedA1` et `startedA2` sont En cours avec deux clés d'ordre placées au-dessus
// de la clé de tête d'une colonne vide ; `blockerA` bloque `blockedA` (relation existante de A).
const board = {
  moveA: "",
  childA: "",
  parentA: "",
  blockerA: "",
  blockedA: "",
  startedA1: "",
  startedA2: "",
  moveB: "",
  childB: "",
  loneB: "",
};
const emptyColumnKey = keyBetween(null, null);
const keyA1 = keyBetween(emptyColumnKey, null);
const keyA2 = keyBetween(keyA1, null);

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  await insertTasksFixture(owner, f, t);
  await insertShoppingFixture(owner, f, sh);
  await insertListsFixture(owner, f, l);
  [extra.dueTodayA] = await insertTasks(owner, f.workspaceA, f.userA, [
    { side: "private", title: "Due aujourd'hui A", dueDate: today },
  ]);
  [extra.dueTodayB, extra.trashedB] = await insertTasks(
    owner,
    f.workspaceB,
    f.userB,
    [
      { side: "pro", title: "Due aujourd'hui B", dueDate: today },
      {
        side: "pro",
        title: "Jetée B",
        deletedAt: new Date().toISOString(),
      },
    ],
  );
  [
    board.moveA,
    board.childA,
    board.parentA,
    board.blockerA,
    board.blockedA,
    board.startedA1,
    board.startedA2,
  ] = await insertTasks(owner, f.workspaceA, f.userA, [
    { side: "private", title: "À déplacer A" },
    { side: "private", title: "À rattacher A" },
    { side: "private", title: "Parente A", contextId: f.contextA },
    { side: "private", title: "Bloquante A" },
    { side: "private", title: "Bloquée A" },
    { side: "private", title: "En cours A 1", statusCategory: "started" },
    { side: "private", title: "En cours A 2", statusCategory: "started" },
  ]);
  await owner.query(
    "update tasks set sort_key = case id when $1 then $3 else $4 end where id in ($1, $2)",
    [board.startedA1, board.startedA2, keyA1, keyA2],
  );
  await owner.query(
    "insert into task_relations (workspace_id, from_task_id, to_task_id, kind) values ($1, $2, $3, 'blocks')",
    [f.workspaceA, board.blockerA, board.blockedA],
  );
  [board.moveB, board.childB, board.loneB] = await insertTasks(
    owner,
    f.workspaceB,
    f.userB,
    [
      { side: "pro", title: "À déplacer B" },
      { side: "pro", title: "À rattacher B" },
      { side: "pro", title: "Seule B" },
    ],
  );
});

afterAll(async () => {
  try {
    // Tâches liées à un client ou une catégorie d'abord (FK), puis les clients et catégories, puis le noyau.
    await owner.query(
      "delete from task_relations where workspace_id = any($1)",
      [[f.workspaceA, f.workspaceB]],
    );
    await owner.query("delete from task_tags where workspace_id = any($1)", [
      [f.workspaceA, f.workspaceB],
    ]);
    await deleteTasksOfFixture(owner, f);
    await deleteClientsFixture(owner, f);
    await deleteListsFixture(owner, f);
    await deleteShoppingFixture(owner, f);
    await deleteCoreFixture(owner, f);
  } finally {
    await Promise.all([owner.end(), db.end()]);
  }
});

function run(
  userId: string,
  workspaceId: string,
  name: string,
  params: unknown,
) {
  const prepared = prepareAction(registry, name, params, "web");
  return db.asUser(userId, (tx, identity) =>
    invokeAction(prepared, {
      workspaceId,
      userId: identity.userId,
      origin: "palette",
      tx,
    }),
  );
}

async function localeOf(workspaceId: string, userId: string) {
  const { rows } = await owner.query<{ locale: string }>(
    "select locale from workspace_members where workspace_id = $1 and user_id = $2",
    [workspaceId, userId],
  );
  return rows[0]?.locale;
}

describe("registre d'actions : isolation entre deux workspaces", () => {
  it("core.listContexts lancé par B sur le workspace de A ne renvoie rien", async () => {
    const result = await run(f.userB, f.workspaceA, "core.listContexts", {
      side: "private",
    });

    expect(result).toEqual([]);
  });

  it("core.listContexts lancé par A sur son workspace renvoie ses contextes", async () => {
    const result = await run(f.userA, f.workspaceA, "core.listContexts", {
      side: "private",
    });

    expect(result).toEqual([
      expect.objectContaining({ id: f.contextA, side: "private" }),
    ]);
  });

  it("core.setLocale lancé par B sur le workspace de A n'écrit rien", async () => {
    const attempt = run(f.userB, f.workspaceA, "core.setLocale", {
      locale: "en",
    });

    await expect(attempt).rejects.toMatchObject({ code: "member_not_found" });
    expect(await localeOf(f.workspaceA, f.userA)).toBe("fr");
    expect(await localeOf(f.workspaceA, f.userA2)).toBe("en");
  });
});

/** Tâches, tags, liens et relations d'un workspace, lus en propriétaire (hors RLS), triés : témoin « rien de changé ». */
async function stateOf(workspaceId: string) {
  const tasks = await owner.query(
    `select id, title, status_category, priority, notes, due_date, deleted_at, side, context_id, completed_at,
       parent_id, sort_key, updated_at
     from tasks where workspace_id = $1 order by id`,
    [workspaceId],
  );
  const tags = await owner.query(
    "select id, name from tags where workspace_id = $1 order by id",
    [workspaceId],
  );
  const links = await owner.query(
    "select task_id, tag_id from task_tags where workspace_id = $1 order by task_id, tag_id",
    [workspaceId],
  );
  const relations = await owner.query(
    `select id, from_task_id, to_task_id, kind from task_relations where workspace_id = $1
     order by from_task_id, to_task_id, kind`,
    [workspaceId],
  );
  return {
    tasks: tasks.rows,
    tags: tags.rows,
    links: links.rows,
    relations: relations.rows,
  };
}

const ids = (list: { id: string }[]) => list.map((item) => item.id);

async function readAll(userId: string, workspaceId: string) {
  const list = (await run(userId, workspaceId, "tasks.list", {})) as {
    tasks: { id: string }[];
  };
  const due = (await run(userId, workspaceId, "tasks.listDueToday", {})) as {
    id: string;
  }[];
  const trash = (await run(userId, workspaceId, "tasks.listTrash", {})) as {
    id: string;
  }[];
  const tags = (await run(userId, workspaceId, "tasks.listTags", {})) as {
    id: string;
  }[];
  return {
    list: ids(list.tasks),
    due: ids(due),
    trash: ids(trash),
    tags: ids(tags),
  };
}

const RLS_REFUSAL = { name: "DatabaseError", code: "42501" };

describe("registre d'actions : isolation des actions tasks.*, session de A sur son workspace", () => {
  it("les lectures de A voient ses tâches (témoin) et rien de B", async () => {
    const seen = await readAll(f.userA, f.workspaceA);

    expect(seen.list).toEqual(
      expect.arrayContaining([t.taskA, t.subtaskA, extra.dueTodayA]),
    );
    expect(seen.due).toContain(extra.dueTodayA);
    expect(seen.trash).toContain(t.trashedTaskA);
    expect(seen.tags).toContain(t.tagA);
    const ofB = [t.taskB, t.subtaskB, extra.dueTodayB, extra.trashedB, t.tagB];
    for (const found of Object.values(seen)) {
      for (const id of ofB) expect(found).not.toContain(id);
    }
  });

  it("tasks.list de A avec le nom de l'espace de B → context_not_found", async () => {
    const attempt = run(f.userA, f.workspaceA, "tasks.list", {
      context: `ctx-B-${f.run}`,
    });

    await expect(attempt).rejects.toMatchObject({ code: "context_not_found" });
  });

  it("get, update, complete, moveToTrash et restore de A sur les tâches de B (active ou à la corbeille) → not_found, B inchangé", async () => {
    const before = await stateOf(f.workspaceB);
    const attempts: [string, Record<string, unknown>][] = [
      ["tasks.get", { taskId: t.taskB }],
      ["tasks.get", { taskId: extra.trashedB }],
      ["tasks.update", { taskId: t.taskB, title: "intrus" }],
      ["tasks.update", { taskId: t.taskB, addTags: ["intrus"] }],
      ["tasks.complete", { taskId: t.taskB }],
      ["tasks.moveToTrash", { taskId: t.taskB }],
      ["tasks.restore", { taskId: t.taskB }],
      ["tasks.restore", { taskId: extra.trashedB }],
    ];

    for (const [name, params] of attempts) {
      await expect(
        run(f.userA, f.workspaceA, name, params),
        `${name} ${JSON.stringify(params)}`,
      ).rejects.toMatchObject({ code: "not_found" });
    }
    expect(await stateOf(f.workspaceB)).toEqual(before);
  });

  it("tasks.create de A sous une parente de B → not_found, rien d'écrit", async () => {
    const before = [await stateOf(f.workspaceA), await stateOf(f.workspaceB)];

    const attempt = run(f.userA, f.workspaceA, "tasks.create", {
      title: "intrus",
      parentId: t.taskB,
    });

    await expect(attempt).rejects.toMatchObject({ code: "not_found" });
    expect([await stateOf(f.workspaceA), await stateOf(f.workspaceB)]).toEqual(
      before,
    );
  });

  it("tasks.create et tasks.update de A avec le nom de l'espace de B → context_not_found, rien d'écrit", async () => {
    const before = [await stateOf(f.workspaceA), await stateOf(f.workspaceB)];
    const attempts: [string, Record<string, unknown>][] = [
      ["tasks.create", { title: "intrus", context: `ctx-B-${f.run}` }],
      ["tasks.update", { taskId: t.taskA, context: `ctx-B-${f.run}` }],
    ];

    for (const [name, params] of attempts) {
      await expect(
        run(f.userA, f.workspaceA, name, params),
        name,
      ).rejects.toMatchObject({ code: "context_not_found" });
    }
    expect([await stateOf(f.workspaceA), await stateOf(f.workspaceB)]).toEqual(
      before,
    );
  });

  it("tasks.update de A avec le nom d'un tag de B : addTags crée un tag dans A, removeTags ne touche pas le lien de B", async () => {
    const tagNameB = `tag-B-${f.run}`;
    const before = await stateOf(f.workspaceB);

    await run(f.userA, f.workspaceA, "tasks.update", {
      taskId: t.taskA,
      addTags: [tagNameB],
    });
    const { rows: linked } = await owner.query<{ workspace_id: string }>(
      `select tg.workspace_id from task_tags tt join tags tg on tg.id = tt.tag_id
       where tt.task_id = $1 and lower(tg.name) = lower($2)`,
      [t.taskA, tagNameB],
    );
    await run(f.userA, f.workspaceA, "tasks.update", {
      taskId: t.taskA,
      removeTags: [tagNameB],
    });

    expect(linked).toEqual([{ workspace_id: f.workspaceA }]);
    expect(await stateOf(f.workspaceB)).toEqual(before);
    const { rows: linksOfTagB } = await owner.query(
      "select task_id from task_tags where tag_id = $1",
      [t.tagB],
    );
    expect(linksOfTagB).toEqual([{ task_id: t.taskB }]);
  });
});

describe("registre d'actions : isolation des actions tasks.*, session de B sur le workspace de A", () => {
  it("les quatre lectures ne renvoient rien", async () => {
    const list = await run(f.userB, f.workspaceA, "tasks.list", {});
    const seen = await readAll(f.userB, f.workspaceA);

    expect(list).toEqual({ tasks: [], truncated: false });
    expect(seen).toEqual({ list: [], due: [], trash: [], tags: [] });
  });

  it("tasks.get d'une tâche de A → not_found", async () => {
    const attempt = run(f.userB, f.workspaceA, "tasks.get", {
      taskId: t.taskA,
    });

    await expect(attempt).rejects.toMatchObject({ code: "not_found" });
  });

  it("les cinq écritures sont refusées (not_found ou 42501), A relu en propriétaire inchangé", async () => {
    const before = await stateOf(f.workspaceA);
    const attempts: [string, Record<string, unknown>, object][] = [
      ["tasks.create", { title: "intrus", side: "private" }, RLS_REFUSAL],
      [
        "tasks.create",
        { title: "intrus", parentId: t.taskA },
        { code: "not_found" },
      ],
      [
        "tasks.create",
        { title: "intrus", context: `ctx-A-${f.run}` },
        { code: "context_not_found" },
      ],
      [
        "tasks.update",
        { taskId: t.taskA, title: "intrus" },
        { code: "not_found" },
      ],
      ["tasks.complete", { taskId: t.taskA }, { code: "not_found" }],
      ["tasks.moveToTrash", { taskId: t.taskA }, { code: "not_found" }],
      ["tasks.restore", { taskId: t.trashedTaskA }, { code: "not_found" }],
    ];

    for (const [name, params, refusal] of attempts) {
      await expect(
        run(f.userB, f.workspaceA, name, params),
        `${name} ${JSON.stringify(params)}`,
      ).rejects.toMatchObject(refusal);
    }
    expect(await stateOf(f.workspaceA)).toEqual(before);
  });

  it("tasks.move, tasks.setParent, tasks.addRelation et tasks.removeRelation sur les tâches de A → not_found, A relu en propriétaire inchangé", async () => {
    const before = await stateOf(f.workspaceA);
    const relation = { kind: "blocks", otherTaskId: board.blockedA };
    const attempts: [string, Record<string, unknown>][] = [
      ["tasks.move", { taskId: board.moveA, statusCategory: "completed" }],
      ["tasks.setParent", { taskId: board.childA, parentId: board.parentA }],
      ["tasks.setParent", { taskId: t.subtaskA, parentId: null }],
      ["tasks.addRelation", { taskId: board.moveA, ...relation }],
      ["tasks.removeRelation", { taskId: board.blockerA, ...relation }],
    ];

    for (const [name, params] of attempts) {
      await expect(
        run(f.userB, f.workspaceA, name, params),
        `${name} ${JSON.stringify(params)}`,
      ).rejects.toMatchObject(NOT_FOUND);
    }
    expect(await stateOf(f.workspaceA)).toEqual(before);
  });

  it("tasks.listBoard ne rend aucune carte de A : cinq colonnes vides, totaux à zéro", async () => {
    const result = await run(f.userB, f.workspaceA, "tasks.listBoard", {
      side: "private",
    });

    expect(result).toEqual(EMPTY_BOARD);
  });
});

const NOT_FOUND = {
  name: "TaskError",
  code: "not_found",
  message: "not_found",
};

const BOARD_ORDER = [
  "backlog",
  "unstarted",
  "started",
  "completed",
  "canceled",
];
const EMPTY_BOARD = {
  columns: BOARD_ORDER.map((category) => ({
    category,
    tasks: [],
    total: 0,
    truncated: false,
  })),
};

type BoardResult = {
  columns: { category: string; tasks: { id: string }[]; total: number }[];
};
const cardsOf = (result: unknown) =>
  (result as BoardResult).columns.flatMap((column) => ids(column.tasks));

/** Ligne d'une tâche lue en propriétaire (hors RLS) : ce que les écritures du tableau et de la parente posent. */
async function rowOf(taskId: string) {
  const { rows } = await owner.query<{
    status_category: string;
    sort_key: string | null;
    parent_id: string | null;
    context_id: string | null;
  }>(
    "select status_category, sort_key, parent_id, context_id from tasks where id = $1",
    [taskId],
  );
  return rows[0];
}

async function relationsBetween(a: string, b: string) {
  const { rows } = await owner.query(
    `select workspace_id, from_task_id, to_task_id, kind from task_relations
     where (from_task_id = $1 and to_task_id = $2) or (from_task_id = $2 and to_task_id = $1)`,
    [a, b],
  );
  return rows;
}

describe("registre d'actions : tableau, parente et relations, session de A sur son workspace (bout en bout)", () => {
  it("tasks.move range la tâche de A dans la colonne visée, entre ses deux voisines", async () => {
    const result = await run(f.userA, f.workspaceA, "tasks.move", {
      taskId: board.moveA,
      statusCategory: "started",
      beforeId: board.startedA1,
      afterId: board.startedA2,
    });

    const row = await rowOf(board.moveA);
    expect(result).toMatchObject({
      id: board.moveA,
      statusCategory: "started",
    });
    expect(result).not.toHaveProperty("sortKey");
    expect(row.status_category).toBe("started");
    expect(row.sort_key! > keyA1 && row.sort_key! < keyA2).toBe(true);
  });

  it("tasks.setParent rattache la tâche de A (elle prend l'espace de la parente), puis la détache avec null", async () => {
    const attached = await run(f.userA, f.workspaceA, "tasks.setParent", {
      taskId: board.childA,
      parentId: board.parentA,
    });
    const rowAttached = await rowOf(board.childA);
    const detached = await run(f.userA, f.workspaceA, "tasks.setParent", {
      taskId: board.childA,
      parentId: null,
    });
    const rowDetached = await rowOf(board.childA);

    expect(attached).toMatchObject({ parentId: board.parentA });
    expect(rowAttached).toMatchObject({
      parent_id: board.parentA,
      context_id: f.contextA,
    });
    expect(detached).toMatchObject({ parentId: null });
    expect(rowDetached).toMatchObject({
      parent_id: null,
      context_id: f.contextA,
    });
  });

  it("tasks.addRelation range le blocage dans le workspace de A, lu depuis la tâche", async () => {
    const result = await run(f.userA, f.workspaceA, "tasks.addRelation", {
      taskId: board.childA,
      kind: "blocked_by",
      otherTaskId: board.blockerA,
    });

    expect(await relationsBetween(board.childA, board.blockerA)).toEqual([
      {
        workspace_id: f.workspaceA,
        from_task_id: board.blockerA,
        to_task_id: board.childA,
        kind: "blocks",
      },
    ]);
    expect(
      ids(
        (result as { relations: { blockedBy: { id: string }[] } }).relations
          .blockedBy,
      ),
    ).toEqual([board.blockerA]);
  });

  it("tasks.removeRelation retire la relation de A", async () => {
    await owner.query(
      "insert into task_relations (workspace_id, from_task_id, to_task_id, kind) values ($1, $2, $3, 'blocks')",
      [f.workspaceA, board.parentA, board.moveA],
    );

    const result = await run(f.userA, f.workspaceA, "tasks.removeRelation", {
      taskId: board.moveA,
      kind: "blocked_by",
      otherTaskId: board.parentA,
    });

    expect(await relationsBetween(board.moveA, board.parentA)).toEqual([]);
    expect(
      (result as { relations: { blockedBy: unknown[] } }).relations.blockedBy,
    ).toEqual([]);
  });

  it("tasks.listBoard de A rend ses colonnes dans l'ordre du tableau et aucune carte de B, même du côté où B a ses tâches", async () => {
    const privateSide = await run(f.userA, f.workspaceA, "tasks.listBoard", {
      side: "private",
    });
    const proSide = await run(f.userA, f.workspaceA, "tasks.listBoard", {
      side: "pro",
    });

    expect(
      (privateSide as BoardResult).columns.map((column) => column.category),
    ).toEqual(BOARD_ORDER);
    expect(cardsOf(privateSide)).toEqual(
      expect.arrayContaining([t.taskA, t.subtaskA, board.startedA1]),
    );
    expect(proSide).toEqual(EMPTY_BOARD);
  });

  it("aucun paramètre ne vise un autre workspace : workspaceId de B en paramètre → invalid_params avant toute transaction, B inchangé", async () => {
    const before = await stateOf(f.workspaceB);
    const attempts: [string, Record<string, unknown>][] = [
      ["tasks.move", { taskId: board.moveB, statusCategory: "started" }],
      ["tasks.setParent", { taskId: board.childB, parentId: board.loneB }],
      [
        "tasks.addRelation",
        { taskId: board.childB, kind: "blocks", otherTaskId: board.loneB },
      ],
      [
        "tasks.removeRelation",
        { taskId: board.childB, kind: "blocks", otherTaskId: board.loneB },
      ],
      ["tasks.listBoard", { side: "pro" }],
    ];

    for (const [name, params] of attempts) {
      expect(
        () =>
          run(f.userA, f.workspaceA, name, {
            ...params,
            workspaceId: f.workspaceB,
          }),
        name,
      ).toThrow(expect.objectContaining({ code: "invalid_params" }));
    }
    expect(await stateOf(f.workspaceB)).toEqual(before);
  });
});

describe("registre d'actions : tableau, parente et relations, session de B sur son workspace avec des identifiants de A", () => {
  /** Chaque tentative est rejouée avec un identifiant inexistant à la place de celui de A : même réponse. */
  async function expectNotFoundLikeUnknown(
    attempts: [string, Record<string, unknown>, string][],
  ) {
    for (const [name, params, key] of attempts) {
      for (const variant of [params, { ...params, [key]: randomUUID() }]) {
        await expect(
          run(f.userB, f.workspaceB, name, variant),
          `${name} ${key}`,
        ).rejects.toMatchObject(NOT_FOUND);
      }
    }
  }

  it("tasks.move d'une tâche de A → not_found, comme un identifiant inexistant ; A et B inchangés", async () => {
    const before = [await stateOf(f.workspaceA), await stateOf(f.workspaceB)];

    await expectNotFoundLikeUnknown([
      [
        "tasks.move",
        { taskId: board.startedA1, statusCategory: "completed" },
        "taskId",
      ],
      [
        "tasks.move",
        { taskId: t.taskA, statusCategory: "started", afterId: board.moveB },
        "taskId",
      ],
    ]);

    expect([await stateOf(f.workspaceA), await stateOf(f.workspaceB)]).toEqual(
      before,
    );
  });

  it("tasks.move d'une tâche de B avec des voisines de A : la place obtenue est celle de voisines inexistantes, la clé ne dépend pas de A", async () => {
    const before = await stateOf(f.workspaceA);
    const move = (params: Record<string, unknown>) =>
      run(f.userB, f.workspaceB, "tasks.move", {
        taskId: board.moveB,
        ...params,
      });

    await move({
      statusCategory: "started",
      beforeId: randomUUID(),
      afterId: randomUUID(),
    });
    const withUnknown = await rowOf(board.moveB);
    await move({ statusCategory: "unstarted" });
    await move({
      statusCategory: "started",
      beforeId: board.startedA1,
      afterId: board.startedA2,
    });
    const withNeighboursOfA = await rowOf(board.moveB);

    expect(withNeighboursOfA).toEqual(withUnknown);
    expect(withNeighboursOfA.sort_key).toBe(emptyColumnKey);
    expect(withNeighboursOfA.sort_key! < keyA1).toBe(true);
    expect(await stateOf(f.workspaceA)).toEqual(before);
  });

  // Un cas par test (les identifiants ne sont connus qu'après beforeAll, d'où les fonctions) : chaque test
  // reste court devant le délai du fichier, même sur la base éphémère de la CI.
  it.each<[string, () => Record<string, unknown>, string]>([
    [
      "d'une tâche de A sous une tâche de B",
      () => ({ taskId: board.childA, parentId: board.loneB }),
      "taskId",
    ],
    [
      "d'une sous-tâche de A, pour la détacher",
      () => ({ taskId: t.subtaskA, parentId: null }),
      "taskId",
    ],
    [
      "d'une tâche de B sous une parente de A",
      () => ({ taskId: board.childB, parentId: board.parentA }),
      "parentId",
    ],
  ])(
    "tasks.setParent %s → not_found, comme un identifiant inexistant ; A et B inchangés",
    async (_case, params, key) => {
      const before = [await stateOf(f.workspaceA), await stateOf(f.workspaceB)];

      await expectNotFoundLikeUnknown([["tasks.setParent", params(), key]]);

      expect([
        await stateOf(f.workspaceA),
        await stateOf(f.workspaceB),
      ]).toEqual(before);
    },
  );

  const relationCases: [string, () => Record<string, unknown>, string][] = [
    [
      "depuis une tâche de A vers une tâche de B",
      () => ({ taskId: board.blockerA, otherTaskId: board.loneB }),
      "taskId",
    ],
    [
      "d'une tâche de B vers une tâche de A",
      () => ({ taskId: board.loneB, otherTaskId: board.blockedA }),
      "otherTaskId",
    ],
    [
      "sur la relation existante de A",
      () => ({ taskId: board.blockerA, otherTaskId: board.blockedA }),
      "taskId",
    ],
  ];

  describe.each(["tasks.addRelation", "tasks.removeRelation"])("%s", (name) => {
    describe.each(["blocks", "blocked_by", "related"])("type %s", (kind) => {
      it.each(relationCases)(
        "%s → not_found, comme un identifiant inexistant ; A et B inchangés",
        async (_case, pair, key) => {
          const before = [
            await stateOf(f.workspaceA),
            await stateOf(f.workspaceB),
          ];

          await expectNotFoundLikeUnknown([[name, { ...pair(), kind }, key]]);

          expect([
            await stateOf(f.workspaceA),
            await stateOf(f.workspaceB),
          ]).toEqual(before);
          expect(
            await relationsBetween(board.blockerA, board.blockedA),
          ).toHaveLength(1);
        },
      );
    });
  });

  it("tasks.listBoard de B ne rend aucune carte de A, ni du côté de A, ni avec l'espace de A (même réponse qu'un espace inexistant)", async () => {
    const list = (params: Record<string, unknown>) =>
      run(f.userB, f.workspaceB, "tasks.listBoard", params);
    const { tasks: tasksOfA } = await stateOf(f.workspaceA);

    const ownSide = await list({ side: "pro" });
    const sideOfA = await list({ side: "private" });
    const spaceOfA = await list({ side: "private", contextId: f.contextA });
    const proSpaceOfA = await list({ side: "pro", contextId: f.contextA });
    const unknownSpace = await list({ side: "pro", contextId: randomUUID() });

    expect(cardsOf(ownSide)).toEqual(
      expect.arrayContaining([board.childB, board.loneB]),
    );
    for (const id of ids(tasksOfA as { id: string }[])) {
      expect(cardsOf(ownSide)).not.toContain(id);
    }
    expect(sideOfA).toEqual(EMPTY_BOARD);
    expect(spaceOfA).toEqual(EMPTY_BOARD);
    expect(proSpaceOfA).toEqual(EMPTY_BOARD);
    expect(unknownSpace).toEqual(EMPTY_BOARD);
  });
});

// Membre des DEUX workspaces : la RLS lui laisse voir et écrire A, même en session de B. Seul le filtre de
// workspace du code (lockTask, isRelationLine) refuse alors des identifiants de A. Les cas ci-dessus (userB,
// non membre de A) ne le prouvent pas : la RLS les refuse seule.
describe("registre d'actions : tableau, parente et relations, session de B d'un membre des deux workspaces avec des identifiants de A (filtre de code seul)", () => {
  beforeAll(async () => {
    await insertDualMember(owner, f);
  });

  async function expectNotFoundLikeUnknown(
    attempts: [string, Record<string, unknown>, string][],
  ) {
    for (const [name, params, key] of attempts) {
      for (const variant of [params, { ...params, [key]: randomUUID() }]) {
        // Étiquette (code de TaskError) : jamais l'erreur brute vers expect.
        expect(
          await rejectionTag(run(f.userAB, f.workspaceB, name, variant)),
          `${name} ${key}`,
        ).toBe(NOT_FOUND.code);
      }
    }
  }

  async function expectUnchanged(attempt: () => Promise<void>) {
    const before = [await stateOf(f.workspaceA), await stateOf(f.workspaceB)];
    await attempt();
    expect([await stateOf(f.workspaceA), await stateOf(f.workspaceB)]).toEqual(
      before,
    );
  }

  it("témoin : le membre des deux workspaces voit A en base (la RLS ne le refuse pas)", async () => {
    const boardOfA = await run(f.userAB, f.workspaceA, "tasks.listBoard", {
      side: "private",
    });

    expect(cardsOf(boardOfA)).toContain(board.startedA1);
  });

  it("tasks.move d'une tâche de A en session de B → not_found ; A et B inchangés", async () => {
    await expectUnchanged(() =>
      expectNotFoundLikeUnknown([
        [
          "tasks.move",
          { taskId: board.startedA1, statusCategory: "completed" },
          "taskId",
        ],
      ]),
    );
  });

  it.each<[string, () => Record<string, unknown>, string]>([
    [
      "d'une tâche de A sous une tâche de B",
      () => ({ taskId: board.childA, parentId: board.loneB }),
      "taskId",
    ],
    [
      "d'une tâche de A sous une parente de A",
      () => ({ taskId: board.childA, parentId: board.parentA }),
      "taskId",
    ],
    [
      "d'une sous-tâche de A, pour la détacher",
      () => ({ taskId: t.subtaskA, parentId: null }),
      "taskId",
    ],
    [
      "d'une tâche de B sous une parente de A",
      () => ({ taskId: board.childB, parentId: board.parentA }),
      "parentId",
    ],
  ])(
    "tasks.setParent %s → not_found ; A et B inchangés",
    async (_case, params, key) => {
      await expectUnchanged(() =>
        expectNotFoundLikeUnknown([["tasks.setParent", params(), key]]),
      );
    },
  );

  describe.each(["tasks.addRelation", "tasks.removeRelation"])("%s", (name) => {
    it.each<[string, () => Record<string, unknown>, string]>([
      [
        "entre deux tâches de A",
        () => ({ taskId: board.blockerA, otherTaskId: board.blockedA }),
        "taskId",
      ],
      [
        "depuis une tâche de A vers une tâche de B",
        () => ({ taskId: board.blockerA, otherTaskId: board.loneB }),
        "taskId",
      ],
      [
        "d'une tâche de B vers une tâche de A",
        () => ({ taskId: board.loneB, otherTaskId: board.blockedA }),
        "otherTaskId",
      ],
    ])(
      "%s → not_found ; A et B inchangés, la relation de A reste",
      async (_case, pair, key) => {
        await expectUnchanged(() =>
          expectNotFoundLikeUnknown([
            [name, { ...pair(), kind: "blocks" }, key],
          ]),
        );
        expect(
          await relationsBetween(board.blockerA, board.blockedA),
        ).toHaveLength(1);
      },
    );
  });
});

/** Listes, articles et ordres d'un workspace, lus en propriétaire (hors RLS) : témoin « rien de changé ». */
async function shoppingStateOf(workspaceId: string) {
  const lists = await owner.query(
    "select id, rev::text from shopping_lists where workspace_id = $1 order by id",
    [workspaceId],
  );
  const items = await owner.query(
    "select id, label, aisle_key, aisle_pinned, checked_at from shopping_items where workspace_id = $1 order by id",
    [workspaceId],
  );
  const orders = await owner.query(
    "select user_id, aisle_keys from shopping_aisle_order where workspace_id = $1 order by user_id",
    [workspaceId],
  );
  const overrides = await owner.query(
    "select id, keyword, aisle_key from shopping_aisle_overrides where workspace_id = $1 order by id",
    [workspaceId],
  );
  return {
    lists: lists.rows,
    items: items.rows,
    orders: orders.rows,
    overrides: overrides.rows,
  };
}

const SHOPPING_WRITES: [string, (item: string) => Record<string, unknown>][] = [
  ["shopping.addItem", () => ({ label: "intrus" })],
  ["shopping.checkItem", (item) => ({ itemId: item })],
  ["shopping.uncheckItem", (item) => ({ itemId: item })],
  ["shopping.renameItem", (item) => ({ itemId: item, label: "piraté" })],
  ["shopping.removeItem", (item) => ({ itemId: item })],
  ["shopping.clearChecked", () => ({})],
  [
    "shopping.moveItemToAisle",
    (item) => ({ itemId: item, aisleKey: "drinks" }),
  ],
  ["shopping.setAisleOrder", () => ({ order: [...AISLE_KEYS].reverse() })],
];

describe("registre d'actions : isolation des actions shopping.*", () => {
  it("shopping.listItems : A voit son article (témoin), jamais celui de B ; A sur le workspace de B ne voit rien", async () => {
    const own = (await run(
      f.userA,
      f.workspaceA,
      "shopping.listItems",
      {},
    )) as {
      aisles: { items: { id: string }[] }[];
    };
    const crossed = (await run(
      f.userA,
      f.workspaceB,
      "shopping.listItems",
      {},
    )) as { id: string | null; aisles: unknown[] };

    const seen = own.aisles.flatMap((a) => a.items.map((i) => i.id));
    expect(seen).toContain(sh.itemA);
    expect(seen).not.toContain(sh.itemB);
    expect(crossed.id).toBeNull();
    expect(crossed.aisles).toEqual([]);
  });

  it("chaque écriture de A sur le workspace de B est refusée (invalid_params ou 42501), B inchangé", async () => {
    const before = await shoppingStateOf(f.workspaceB);

    for (const [name, params] of SHOPPING_WRITES) {
      const code = await run(
        f.userA,
        f.workspaceB,
        name,
        params(sh.itemB),
      ).then(
        () => "ok",
        (e: unknown) => errorTag(e),
      );

      expect(["invalid_params", "42501"], `${name} : ${code}`).toContain(code);
    }

    expect(await shoppingStateOf(f.workspaceB)).toEqual(before);
  });

  it("A sur son workspace avec l'article de B : check, uncheck, rename, remove, move → invalid_params, B inchangé", async () => {
    const before = await shoppingStateOf(f.workspaceB);

    const itemWrites = [
      "shopping.checkItem",
      "shopping.uncheckItem",
      "shopping.renameItem",
      "shopping.removeItem",
      "shopping.moveItemToAisle",
    ];
    for (const [name, params] of SHOPPING_WRITES.filter(([n]) =>
      itemWrites.includes(n),
    )) {
      const code = await run(
        f.userA,
        f.workspaceA,
        name,
        params(sh.itemB),
      ).then(
        () => "ok",
        (e: unknown) => errorTag(e),
      );

      expect(code, name).toBe("invalid_params");
    }

    expect(await shoppingStateOf(f.workspaceB)).toEqual(before);
  });

  it("shopping.clearChecked de A ne supprime que ses articles cochés", async () => {
    const beforeB = await shoppingStateOf(f.workspaceB);
    const witness = await owner.query(
      "select checked_at from shopping_items where id = $1 and workspace_id = $2",
      [sh.checkedItemA, f.workspaceA],
    );
    expect(witness.rows).toHaveLength(1);
    expect(witness.rows[0].checked_at).not.toBeNull();

    await run(f.userA, f.workspaceA, "shopping.clearChecked", {});

    const { rows } = await owner.query(
      "select id from shopping_items where workspace_id = $1",
      [f.workspaceA],
    );
    expect(rows.map((r) => r.id)).toEqual([sh.itemA]);
    expect(await shoppingStateOf(f.workspaceB)).toEqual(beforeB);
  });
});

/** Souhaits, éléments de bucket list et catégories d'un workspace, lus en propriétaire (hors RLS). */
async function listsStateOf(workspaceId: string) {
  const state: Record<string, unknown[]> = {};
  for (const [key, query] of [
    [
      "wishlist",
      "select id, title, url, price_cents, priority, category_id, purchased_at, image_url from wishlist_items",
    ],
    [
      "bucket",
      "select id, title, category_id, due_on, done_at from bucket_items",
    ],
    ["categories", "select id, kind, key, name, position from list_categories"],
  ] as const) {
    const { rows } = await owner.query(
      `${query} where workspace_id = $1 order by id`,
      [workspaceId],
    );
    state[key] = rows;
  }
  return state;
}

const LISTS_WRITES: [string, Record<string, unknown>][] = [
  ["wishlist.addItem", { title: "intrus" }],
  ["wishlist.addItem", { title: "intrus", categoryId: l.wishCategoryB }],
  ["wishlist.updateItem", { itemId: l.wishItemB, title: "piraté" }],
  ["wishlist.markPurchased", { itemId: l.wishItemB, purchased: true }],
  ["wishlist.removeItem", { itemId: l.wishItemB }],
  ["wishlist.saveCategory", { id: l.wishCategoryB, name: "piratée" }],
  ["wishlist.removeCategory", { categoryId: l.wishCategoryB }],
  ["bucket.addItem", { title: "intrus", categoryId: l.bucketCategoryB }],
  ["bucket.updateItem", { itemId: l.bucketItemB, title: "piraté" }],
  ["bucket.markDone", { itemId: l.bucketItemB, done: true }],
  ["bucket.removeItem", { itemId: l.bucketItemB }],
  ["bucket.saveCategory", { id: l.bucketCategoryB, name: "piratée" }],
  ["bucket.removeCategory", { categoryId: l.bucketCategoryB }],
];
const REFUSALS = [
  "invalid_params",
  "item_not_found",
  "category_not_found",
  "42501",
];

describe("registre d'actions : isolation des actions wishlist.*, bucket.* et catégories", () => {
  it("les lectures de A rendent ses éléments (témoin), jamais ceux de B ; A sur le workspace de B ne voit rien", async () => {
    const ids = (value: unknown) => JSON.stringify(value);

    const wishA = ids(
      await run(f.userA, f.workspaceA, "wishlist.listItems", {}),
    );
    const bucketA = ids(
      await run(f.userA, f.workspaceA, "bucket.listItems", {}),
    );
    const catsA = ids(
      await run(f.userA, f.workspaceA, "wishlist.listCategories", {}),
    );
    const crossed = ids([
      await run(f.userA, f.workspaceB, "wishlist.listItems", {}),
      await run(f.userA, f.workspaceB, "bucket.listItems", {}),
      await run(f.userA, f.workspaceB, "wishlist.listCategories", {}),
      await run(f.userA, f.workspaceB, "bucket.listCategories", {}),
    ]);

    expect(wishA).toContain(l.wishItemA);
    expect(wishA).not.toContain(l.wishItemB);
    expect(bucketA).toContain(l.bucketItemA);
    expect(bucketA).not.toContain(l.bucketItemB);
    expect(catsA).toContain(l.wishCategoryA);
    expect(catsA).not.toContain(l.wishCategoryB);
    for (const id of [
      l.wishItemB,
      l.bucketItemB,
      l.wishCategoryB,
      l.bucketCategoryB,
    ]) {
      expect(crossed).not.toContain(id);
    }
  });

  // Découpé par famille et par workspace visé : la base éphémère de la CI est environ cinq fois plus lente,
  // 26 appels dans un seul `it` dépassaient 20 s.
  const families: [string, string[]][] = [
    [
      "souhaits",
      [
        "wishlist.addItem",
        "wishlist.updateItem",
        "wishlist.markPurchased",
        "wishlist.removeItem",
      ],
    ],
    [
      "catégories de la wishlist",
      ["wishlist.saveCategory", "wishlist.removeCategory"],
    ],
    [
      "éléments de la bucket list",
      [
        "bucket.addItem",
        "bucket.updateItem",
        "bucket.markDone",
        "bucket.removeItem",
      ],
    ],
    [
      "catégories de la bucket list",
      ["bucket.saveCategory", "bucket.removeCategory"],
    ],
  ];
  const targets: [string, () => string][] = [
    ["workspace de B", () => f.workspaceB],
    ["workspace de A, identifiants de B", () => f.workspaceA],
  ];

  for (const [familyLabel, names] of families) {
    for (const [targetLabel, target] of targets) {
      it(`écritures sur les ${familyLabel} de A visant B (${targetLabel}) : refusées, B inchangé`, async () => {
        const workspace = target();
        const before = await listsStateOf(f.workspaceB);

        for (const [name, params] of LISTS_WRITES.filter(([n]) =>
          names.includes(n),
        )) {
          const code = await run(f.userA, workspace, name, params).then(
            () => "ok",
            (e: unknown) => errorTag(e),
          );

          // Un ajout sans catégorie dans son propre workspace est légitime : seul B doit rester intact.
          if (code === "ok") {
            expect(workspace, name).toBe(f.workspaceA);
            expect(
              params.itemId ?? params.id ?? params.categoryId,
              name,
            ).toBeUndefined();
          } else {
            expect(REFUSALS, `${name} : ${code}`).toContain(code);
          }
        }

        expect(await listsStateOf(f.workspaceB)).toEqual(before);
      });
    }
  }

  it("saveCategory en création sur B, addItem sans catégorie sur B : refusés, B inchangé", async () => {
    const before = await listsStateOf(f.workspaceB);
    const cases: [string, Record<string, unknown>][] = [
      ["wishlist.saveCategory", { name: "intruse" }],
      ["bucket.saveCategory", { name: "intruse" }],
      ["wishlist.addItem", { title: "intrus" }],
      ["bucket.addItem", { title: "intrus" }],
    ];

    for (const [name, params] of cases) {
      const code = await run(f.userA, f.workspaceB, name, params).then(
        () => "ok",
        (e: unknown) => errorTag(e),
      );

      expect(code, name).not.toBe("ok");
      expect(REFUSALS, `${name} : ${code}`).toContain(code);
    }

    expect(await listsStateOf(f.workspaceB)).toEqual(before);
  });

  it("updateItem d'un élément de A avec la catégorie de B : category_not_found, élément de A inchangé", async () => {
    const stateA = async () =>
      JSON.stringify(
        (
          await owner.query(
            "select category_id from wishlist_items where id = $1 union all select category_id from bucket_items where id = $2",
            [l.wishItemA, l.bucketItemA],
          )
        ).rows,
      );
    const before = await stateA();

    const wish = await run(f.userA, f.workspaceA, "wishlist.updateItem", {
      itemId: l.wishItemA,
      categoryId: l.wishCategoryB,
    }).then(
      () => "ok",
      (e: unknown) => errorTag(e),
    );
    const bucket = await run(f.userA, f.workspaceA, "bucket.updateItem", {
      itemId: l.bucketItemA,
      categoryId: l.bucketCategoryB,
    }).then(
      () => "ok",
      (e: unknown) => errorTag(e),
    );

    expect(wish).toBe("category_not_found");
    expect(bucket).toBe("category_not_found");
    expect(await stateA()).toBe(before);
  });
});

// Clients et catégories de tâches (todo-pro, tâche 10) : actions clients.*, tasks.*Category*, et client / category
// par nom dans tasks.*. A : un client, une catégorie dans un espace Pro ; B : un client, une catégorie dans le
// sien. Découpé par famille d'actions et par workspace visé, quelques appels par `it` (la base de la CI est
// environ cinq fois plus lente). Aucun nom d'une des deux parties n'est lu par l'autre.

const refs = {
  proA: "",
  proAName: "",
  clientA: "",
  clientAName: "",
  catA: "",
  catAName: "",
  clientB: "",
  clientBName: "",
  catB: "",
  catBName: "",
};

/** Clients et catégories d'un workspace, lus en propriétaire (hors RLS), triés : témoin « rien de changé ». */
async function refsStateOf(workspaceId: string) {
  const clients = await owner.query(
    "select id, name, parent_id, context_id, archived_at from clients where workspace_id = $1 order by id",
    [workspaceId],
  );
  const categories = await owner.query(
    "select id, name, position, context_id, archived_at from task_categories where workspace_id = $1 order by id",
    [workspaceId],
  );
  return { clients: clients.rows, categories: categories.rows };
}

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: unknown) => errorTag(error),
  );

// Posé après la fixture du noyau (les `beforeAll` s'exécutent dans l'ordre) : un client et une catégorie dans
// A (espace Pro de plus) et dans B, par le propriétaire.
beforeAll(async () => {
  refs.proAName = `Pro-A-${f.run}`;
  refs.proA = await insertProContext(owner, f.workspaceA, refs.proAName);
  refs.clientAName = `client-A-${f.run}`;
  refs.clientBName = `client-B-${f.run}`;
  refs.catAName = `cat-A-${f.run}`;
  refs.catBName = `cat-B-${f.run}`;
  const insertClient = async (
    workspace: string,
    context: string,
    name: string,
  ) =>
    (
      await owner.query<{ id: string }>(
        "insert into clients (workspace_id, context_id, name) values ($1, $2, $3) returning id",
        [workspace, context, name],
      )
    ).rows[0]!.id;
  const insertCategory = async (
    workspace: string,
    context: string,
    name: string,
  ) =>
    (
      await owner.query<{ id: string }>(
        "insert into task_categories (workspace_id, context_id, name, position) values ($1, $2, $3, 0) returning id",
        [workspace, context, name],
      )
    ).rows[0]!.id;
  refs.clientA = await insertClient(f.workspaceA, refs.proA, refs.clientAName);
  refs.clientB = await insertClient(f.workspaceB, f.contextB, refs.clientBName);
  refs.catA = await insertCategory(f.workspaceA, refs.proA, refs.catAName);
  refs.catB = await insertCategory(f.workspaceB, f.contextB, refs.catBName);
});

describe("registre d'actions : clients et catégories, lectures", () => {
  it("session de A sur son workspace : voit son client et sa catégorie (témoin), rien de B", async () => {
    const clients = (await run(f.userA, f.workspaceA, "clients.list", {})) as {
      id: string;
      context: string;
    }[];
    const categories = (await run(
      f.userA,
      f.workspaceA,
      "tasks.listCategories",
      {},
    )) as { id: string; context: string }[];

    expect(clients).toEqual([
      expect.objectContaining({ id: refs.clientA, context: refs.proAName }),
    ]);
    expect(categories).toEqual([
      expect.objectContaining({ id: refs.catA, context: refs.proAName }),
    ]);
    expect(JSON.stringify([clients, categories])).not.toContain(refs.clientB);
    expect(JSON.stringify([clients, categories])).not.toContain(refs.catB);
  });

  it("session de A : clients.listRecent ne rend aucun client de B", async () => {
    const recent = (await run(
      f.userA,
      f.workspaceA,
      "clients.listRecent",
      {},
    )) as { id: string }[];

    expect(ids(recent)).not.toContain(refs.clientB);
  });

  it("session de B sur le workspace de A : clients.list, clients.listRecent et tasks.listCategories ne rendent rien", async () => {
    const seen = [
      await run(f.userB, f.workspaceA, "clients.list", {
        includeArchived: true,
      }),
      await run(f.userB, f.workspaceA, "clients.listRecent", {}),
      await run(f.userB, f.workspaceA, "tasks.listCategories", {
        includeArchived: true,
      }),
    ];

    expect(seen).toEqual([[], [], []]);
  });

  it("session de A : le nom de l'espace de B ne désigne rien (context_not_found) pour clients.list et tasks.listCategories", async () => {
    const codes = [
      await codeOf(
        run(f.userA, f.workspaceA, "clients.list", {
          context: `ctx-B-${f.run}`,
        }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.listCategories", {
          context: `ctx-B-${f.run}`,
        }),
      ),
    ];

    expect(codes).toEqual(["context_not_found", "context_not_found"]);
  });
});

describe("registre d'actions : clients et catégories, tasks.* par nom, session de A", () => {
  it("tasks.create et tasks.update avec le client de B par son nom → client_not_found, rien d'écrit", async () => {
    const before = [await stateOf(f.workspaceA), await stateOf(f.workspaceB)];

    const codes = [
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.create", {
          title: "intrus",
          client: refs.clientBName,
        }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.update", {
          taskId: t.taskA,
          client: refs.clientBName,
        }),
      ),
    ];

    expect(codes).toEqual(["client_not_found", "client_not_found"]);
    expect([await stateOf(f.workspaceA), await stateOf(f.workspaceB)]).toEqual(
      before,
    );
  });

  it("tasks.create avec la catégorie de B par son nom, dans l'espace Pro de A → category_not_found, rien d'écrit", async () => {
    const before = await stateOf(f.workspaceA);

    const code = await codeOf(
      run(f.userA, f.workspaceA, "tasks.create", {
        title: "intrus",
        context: refs.proAName,
        category: refs.catBName,
      }),
    );

    expect(code).toBe("category_not_found");
    expect(await stateOf(f.workspaceA)).toEqual(before);
  });

  it("tasks.list et tasks.listBoard avec le client ou la catégorie de B par leur nom → erreur, jamais un filtre ignoré", async () => {
    const codes = [
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.list", { client: refs.clientBName }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.list", { category: refs.catBName }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.listBoard", {
          side: "pro",
          client: refs.clientBName,
        }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.listBoard", {
          side: "pro",
          category: refs.catBName,
        }),
      ),
    ];

    expect(codes).toEqual([
      "client_not_found",
      "category_not_found",
      "client_not_found",
      "category_not_found",
    ]);
  });
});

describe("registre d'actions : clients et catégories, écritures, session de A visant B", () => {
  it("clients.update, clients.archive et clients.unarchive sur le client de B → client_not_found, B inchangé", async () => {
    const before = await refsStateOf(f.workspaceB);

    const codes = [
      await codeOf(
        run(f.userA, f.workspaceA, "clients.update", {
          id: refs.clientB,
          name: "intrus",
        }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "clients.archive", { id: refs.clientB }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "clients.unarchive", { id: refs.clientB }),
      ),
    ];

    expect(codes).toEqual([
      "client_not_found",
      "client_not_found",
      "client_not_found",
    ]);
    expect(await refsStateOf(f.workspaceB)).toEqual(before);
  });

  it("clients.create avec le client de B pour parent, ou l'espace de B → client_not_found, context_not_found, B inchangé", async () => {
    const before = [
      await refsStateOf(f.workspaceA),
      await refsStateOf(f.workspaceB),
    ];

    const codes = [
      await codeOf(
        run(f.userA, f.workspaceA, "clients.create", {
          name: "intrus",
          parent: refs.clientBName,
        }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "clients.create", {
          name: "intrus",
          context: `ctx-B-${f.run}`,
        }),
      ),
    ];

    expect(codes).toEqual(["client_not_found", "context_not_found"]);
    expect([
      await refsStateOf(f.workspaceA),
      await refsStateOf(f.workspaceB),
    ]).toEqual(before);
  });

  it("tasks.saveCategory (renommage), moveCategory, archiveCategory, unarchiveCategory sur la catégorie de B → category_not_found, B inchangé", async () => {
    const before = await refsStateOf(f.workspaceB);

    const codes = [
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.saveCategory", {
          id: refs.catB,
          name: "intrus",
        }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.moveCategory", {
          id: refs.catB,
          direction: "down",
        }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.archiveCategory", { id: refs.catB }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.unarchiveCategory", {
          id: refs.catB,
        }),
      ),
    ];

    expect(codes).toEqual([
      "category_not_found",
      "category_not_found",
      "category_not_found",
      "category_not_found",
    ]);
    expect(await refsStateOf(f.workspaceB)).toEqual(before);
  });

  it("tasks.saveCategory (création) et tasks.createStarterCategories dans l'espace de B → context_not_found, B inchangé", async () => {
    const before = await refsStateOf(f.workspaceB);

    const codes = [
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.saveCategory", {
          context: `ctx-B-${f.run}`,
          name: "intrus",
        }),
      ),
      await codeOf(
        run(f.userA, f.workspaceA, "tasks.createStarterCategories", {
          context: `ctx-B-${f.run}`,
        }),
      ),
    ];

    expect(codes).toEqual(["context_not_found", "context_not_found"]);
    expect(await refsStateOf(f.workspaceB)).toEqual(before);
  });
});

describe("registre d'actions : clients et catégories, écritures, session de B sur le workspace de A", () => {
  it("clients.update, clients.archive, clients.unarchive avec les identifiants de A → client_not_found, A inchangé", async () => {
    const before = await refsStateOf(f.workspaceA);

    const codes = [
      await codeOf(
        run(f.userB, f.workspaceA, "clients.update", {
          id: refs.clientA,
          name: "intrus",
        }),
      ),
      await codeOf(
        run(f.userB, f.workspaceA, "clients.archive", { id: refs.clientA }),
      ),
      await codeOf(
        run(f.userB, f.workspaceA, "clients.unarchive", { id: refs.clientA }),
      ),
    ];

    expect(codes).toEqual([
      "client_not_found",
      "client_not_found",
      "client_not_found",
    ]);
    expect(await refsStateOf(f.workspaceA)).toEqual(before);
  });

  it("les actions de catégories avec les identifiants et l'espace de A → refusées, A inchangé", async () => {
    const before = await refsStateOf(f.workspaceA);

    const codes = [
      await codeOf(
        run(f.userB, f.workspaceA, "tasks.saveCategory", {
          id: refs.catA,
          name: "intrus",
        }),
      ),
      await codeOf(
        run(f.userB, f.workspaceA, "tasks.moveCategory", {
          id: refs.catA,
          direction: "down",
        }),
      ),
      await codeOf(
        run(f.userB, f.workspaceA, "tasks.archiveCategory", { id: refs.catA }),
      ),
      await codeOf(
        run(f.userB, f.workspaceA, "tasks.saveCategory", {
          context: refs.proAName,
          name: "intrus",
        }),
      ),
    ];

    expect(codes).toEqual([
      "category_not_found",
      "category_not_found",
      "category_not_found",
      "context_not_found",
    ]);
    expect(await refsStateOf(f.workspaceA)).toEqual(before);
  });
});

describe("registre d'actions : clients et catégories, bout en bout, session de A sur son workspace", () => {
  it("clients.create range le client dans l'espace de A ; tasks.create par nom (espace en minuscules) lui donne le côté Pro, son espace et la catégorie ; tasks.list les retrouve", async () => {
    const created = (await run(f.userA, f.workspaceA, "clients.create", {
      name: `neuf-A-${f.run}`,
      context: refs.proAName,
    })) as { id: string };
    const task = (await run(f.userA, f.workspaceA, "tasks.create", {
      title: "Corriger les balises",
      client: `NEUF-a-${f.run}`,
      category: refs.catAName,
    })) as { id: string };
    const byContext = (await run(f.userA, f.workspaceA, "tasks.create", {
      title: "Par l'espace",
      context: refs.proAName.toLowerCase(),
      category: refs.catAName,
    })) as { id: string };
    const list = (await run(f.userA, f.workspaceA, "tasks.list", {
      client: `neuf-A-${f.run}`,
      category: refs.catAName,
    })) as { tasks: { id: string; title: string }[] };

    const { rows } = await owner.query(
      "select id, workspace_id, side, context_id, client_id, category_id from tasks where id = any($1) order by title",
      [[task.id, byContext.id]],
    );
    expect(rows).toEqual([
      {
        id: task.id,
        workspace_id: f.workspaceA,
        side: "pro",
        context_id: refs.proA,
        client_id: created.id,
        category_id: refs.catA,
      },
      {
        id: byContext.id,
        workspace_id: f.workspaceA,
        side: "pro",
        context_id: refs.proA,
        client_id: null,
        category_id: refs.catA,
      },
    ]);
    expect(list.tasks.map((x) => x.title)).toEqual(["Corriger les balises"]);
    expect(ids(list.tasks)).not.toContain(t.taskB);
  });

  it("la même tâche, lue avec un client et une catégorie de B par leur nom, ne se voit pas : client_not_found", async () => {
    const code = await codeOf(
      run(f.userA, f.workspaceA, "tasks.list", { client: refs.clientBName }),
    );

    expect(code).toBe("client_not_found");
  });
});
