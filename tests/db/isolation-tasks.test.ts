// @vitest-environment node
import { type PoolClient } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../factories/core";
import { createAsUser } from "../factories/backend-tx";
import { rejectionTag } from "../factories/error-tag";
import {
  GRANT_REFUSAL as GRANT_TAG,
  OK,
  outcome,
  refusalTag,
  RLS_REFUSAL,
  tagged,
} from "../factories/refusal";
import { insertTasksFixture, newTasksFixture } from "../factories/tasks";
import { createTestPool } from "../factories/pool";

// Isolation de la to-do au niveau de la base (ADR-002) : tasks, tags, task_tags, en app_backend,
// claims posés à la main, AUCUN filtre applicatif. Les clauses `= any(...)` ne font que restreindre
// aux lignes de ce run. Chaque transaction est annulée.

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "tests/db/isolation-tasks.test.ts : DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

// 42501 couvre deux couches : WITH CHECK de la RLS et droit absent ; `refusalTag` les distingue et
// reconnaît la RLS positivement (message « row-level security »).
const FOREIGN_KEY_VIOLATION = "23503";

const owner = createTestPool(ownerUrl, { max: 1, tagErrors: true });
const backend = createTestPool(backendUrl, { max: 2 });
const f = newCoreFixture();
const t = newTasksFixture();

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  await insertTasksFixture(owner, f, t);
});

// Exécuté même si l'insertion échoue à mi-chemin : suppression par workspace.
afterAll(async () => {
  try {
    await deleteCoreFixture(owner, f);
  } finally {
    await Promise.all([owner.end(), backend.end()]);
  }
});

const asUser = createAsUser(backend);

type Table = "tasks" | "tags" | "task_tags";

async function countByWorkspace(
  db: PoolClient,
  table: Table,
  workspaceIds: string[],
): Promise<number> {
  const result = await db.query(
    `select count(*)::int as n from ${table} where workspace_id = any($1)`,
    [workspaceIds],
  );
  return result.rows[0].n;
}

async function countAll(db: PoolClient, workspaceIds: string[]) {
  return {
    tasks: await countByWorkspace(db, "tasks", workspaceIds),
    tags: await countByWorkspace(db, "tags", workspaceIds),
    taskTags: await countByWorkspace(db, "task_tags", workspaceIds),
  };
}

async function rowCount(db: PoolClient, sql: string, params: unknown[]) {
  return (await db.query(sql, params)).rowCount;
}

describe("isolation de tasks, tags, task_tags : lecture", () => {
  it("l'utilisateur de B ne lit aucune tâche, aucun tag ni aucun lien de A, corbeille comprise", async () => {
    const seen = await asUser(f.userB, (db) => countAll(db, [f.workspaceA]));

    expect(seen).toEqual({ tasks: 0, tags: 0, taskTags: 0 });
  });

  it("l'utilisateur de B lit ses propres tâches, tags et liens", async () => {
    const seen = await asUser(f.userB, (db) =>
      countAll(db, [f.workspaceA, f.workspaceB]),
    );

    expect(seen).toEqual({ tasks: 2, tags: 1, taskTags: 1 });
  });

  it("un membre de A lit les tâches de A, sous-tâche et corbeille comprises", async () => {
    const seen = await asUser(f.userA2, (db) =>
      countAll(db, [f.workspaceA, f.workspaceB]),
    );

    expect(seen).toEqual({ tasks: 3, tags: 1, taskTags: 1 });
  });

  it("sans claims, ne lit rien", async () => {
    const seen = await asUser(null, (db) =>
      countAll(db, [f.workspaceA, f.workspaceB]),
    );

    expect(seen).toEqual({ tasks: 0, tags: 0, taskTags: 0 });
  });
});

describe("isolation de tasks, tags, task_tags : insertion", () => {
  it.each([
    [
      "une tâche",
      "insert into tasks (workspace_id, side, title, origin) values ($1, 'private', 'intrus', 'app')",
      () => [f.workspaceA],
    ],
    [
      "une sous-tâche d'une tâche de A",
      "insert into tasks (workspace_id, side, parent_id, title, origin) values ($1, 'private', $2, 'intrus', 'app')",
      () => [f.workspaceA, t.taskA],
    ],
    [
      "un tag",
      "insert into tags (workspace_id, name) values ($1, 'intrus')",
      () => [f.workspaceA],
    ],
    [
      "un lien entre une tâche et un tag de A",
      "insert into task_tags (workspace_id, task_id, tag_id) values ($1, $2, $3)",
      () => [f.workspaceA, t.trashedTaskA, t.tagA],
    ],
  ])(
    "l'utilisateur de B ne peut pas insérer %s dans A (RLS)",
    async (_label, sql, params) => {
      const insert = asUser(f.userB, (db) => db.query(sql, params()));

      expect(await outcome(tagged(insert))).toBe(RLS_REFUSAL);
    },
  );

  it.each([
    [
      "une sous-tâche de B rattachée à une tâche de A",
      "insert into tasks (workspace_id, side, parent_id, title, origin) values ($1, 'private', $2, 'intrus', 'app')",
      () => [f.workspaceB, t.taskA],
    ],
    [
      "une tâche de B dans un espace de A",
      "insert into tasks (workspace_id, side, context_id, title, origin) values ($1, 'private', $2, 'intrus', 'app')",
      () => [f.workspaceB, f.contextA],
    ],
    [
      "un lien de B vers une tâche de A",
      "insert into task_tags (workspace_id, task_id, tag_id) values ($1, $2, $3)",
      () => [f.workspaceB, t.trashedTaskA, t.tagB],
    ],
    [
      "un lien de B vers un tag de A",
      "insert into task_tags (workspace_id, task_id, tag_id) values ($1, $2, $3)",
      () => [f.workspaceB, t.subtaskB, t.tagA],
    ],
  ])("refuse %s (clé étrangère composite)", async (_label, sql, params) => {
    const insert = asUser(f.userB, (db) => db.query(sql, params()));

    expect(await rejectionTag(insert)).toBe(FOREIGN_KEY_VIOLATION);
  });

  // Avec une clé (task_id, tag_id), l'insertion (workspace_B, tâche_A, tag_A) heurtait le lien de A
  // avant la FK composite : 23505 (ou 0 ligne avec ON CONFLICT DO NOTHING) si le lien existait chez A,
  // 23503 sinon. La clé porte workspace_id : la ligne de B ne heurte jamais celle de A, seule la FK répond.
  it.each([
    ["sans ON CONFLICT", ""],
    ["avec ON CONFLICT DO NOTHING", "on conflict do nothing"],
  ])(
    "B ne peut plus sonder un lien de A (%s) : même refus que le lien existe chez A ou non",
    async (_label, onConflict) => {
      const attempt = (taskId: string) =>
        asUser(f.userB, async (db) => ({
          rows: (
            await db.query(
              `insert into task_tags (workspace_id, task_id, tag_id) values ($1, $2, $3) ${onConflict}`,
              [f.workspaceB, taskId, t.tagA],
            )
          ).rowCount,
        })).catch((error) => ({ code: error.code }));

      const results = {
        // taskA porte tagA chez A ; trashedTaskA ne le porte pas.
        linkExistsInA: await attempt(t.taskA),
        noLinkInA: await attempt(t.trashedTaskA),
      };

      const refusal = { code: FOREIGN_KEY_VIOLATION };
      expect(results).toEqual({ linkExistsInA: refusal, noLinkInA: refusal });
    },
  );

  it("verrou : la clé primaire de task_tags porte workspace_id", async () => {
    const definition = await owner.query(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'task_tags_pk' and conrelid = 'public.task_tags'::regclass",
    );

    expect(definition.rows).toEqual([
      { def: "PRIMARY KEY (workspace_id, task_id, tag_id)" },
    ]);
  });

  it.each([
    ["DO NOTHING", "do nothing"],
    ["DO UPDATE", "do update set name = excluded.name"],
  ])(
    "INSERT … ON CONFLICT %s d'un tag avec le workspace_id de A est refusé et ne révèle pas si le nom existe",
    async (_label, action) => {
      const attempt = (name: string) =>
        asUser(f.userB, (db) =>
          db.query(
            `insert into tags (workspace_id, name) values ($1, $2)
             on conflict (workspace_id, lower(name)) ${action}`,
            [f.workspaceA, name],
          ),
        ).then(
          () => OK,
          (error: unknown) => refusalTag(error),
        );

      const codes = await Promise.all([
        attempt(`tag-A-${f.run}`),
        attempt(`absent-${f.run}`),
      ]);

      expect(codes).toEqual([RLS_REFUSAL, RLS_REFUSAL]);
    },
  );
});

describe("isolation de tasks, tags, task_tags : modification et suppression", () => {
  it.each([
    [
      "renommer une tâche",
      "update tasks set title = 'piraté' where id = $1",
      t.taskA,
    ],
    [
      "cocher une tâche",
      "update tasks set status_category = 'completed', completed_at = now() where id = $1",
      t.subtaskA,
    ],
    [
      "mettre une tâche à la corbeille",
      "update tasks set deleted_at = now() where id = $1",
      t.taskA,
    ],
    [
      "restaurer une tâche de la corbeille",
      "update tasks set deleted_at = null where id = $1",
      t.trashedTaskA,
    ],
    [
      "vider l'espace d'une tâche",
      "update tasks set context_id = null where id = $1",
      t.taskA,
    ],
    [
      "déplacer une tâche dans le tableau (clé d'ordre)",
      "update tasks set sort_key = 'a1' where id = $1",
      t.taskA,
    ],
    [
      "détacher une sous-tâche",
      "update tasks set parent_id = null where id = $1",
      t.subtaskA,
    ],
    [
      "renommer un tag",
      "update tags set name = 'piraté' where id = $1",
      t.tagA,
    ],
    [
      "retirer un tag d'une tâche",
      "delete from task_tags where task_id = $1",
      t.taskA,
    ],
  ])(
    "l'utilisateur de B ne peut pas %s de A (la même instruction touche une ligne pour un membre de A)",
    async (_label, sql, id) => {
      // Témoin positif : le 0 de B ne peut pas venir d'un id ou d'un where faux.
      const affected = {
        userB: await asUser(f.userB, (db) => rowCount(db, sql, [id])),
        memberOfA: await asUser(f.userA2, (db) => rowCount(db, sql, [id])),
      };

      expect(affected).toEqual({ userB: 0, memberOfA: 1 });
    },
  );

  // Instruction sans WHERE ni RETURNING : la policy SELECT ne peut pas « cacher » une cible choisie par un
  // id. L'utilisateur de B n'atteint que les lignes de B (le nombre affecté est celui des lignes de B),
  // celles de A restent intactes à la relecture propriétaire (la transaction de B est annulée : la
  // relecture prouve l'absence d'effet pendant l'instruction par le décompte, pas après coup).
  it.each([
    ["la clé d'ordre", "update tasks set sort_key = 'a1'"],
    ["le rattachement parent", "update tasks set parent_id = null"],
  ])(
    "UPDATE de %s sans WHERE ni RETURNING par l'utilisateur de B : n'affecte que les lignes de B",
    async (_label, sql) => {
      const before = await owner.query(
        "select id, sort_key, parent_id from tasks where workspace_id = $1 order by id",
        [f.workspaceA],
      );

      const { ownRows, affected } = await asUser(f.userB, async (db) => ({
        ownRows: await countByWorkspace(db, "tasks", [f.workspaceB]),
        affected: await rowCount(db, sql, []),
      }));

      const after = await owner.query(
        "select id, sort_key, parent_id from tasks where workspace_id = $1 order by id",
        [f.workspaceA],
      );
      expect(before.rows.length).toBeGreaterThan(0);
      expect(affected).toBe(ownRows);
      expect(after.rows).toEqual(before.rows);
    },
  );

  it.each([
    [
      "tasks",
      "update tasks set title = 'piraté' where id = $1 returning *",
      t.taskA,
    ],
    [
      "tags",
      "update tags set name = 'piraté' where id = $1 returning *",
      t.tagA,
    ],
    [
      "task_tags",
      "delete from task_tags where tag_id = $1 returning *",
      t.tagA,
    ],
  ])(
    "… RETURNING sur une ligne de A (%s) ne renvoie rien à l'utilisateur de B",
    async (_label, sql, id) => {
      const rows = await asUser(
        f.userB,
        async (db) => (await db.query(sql, [id])).rows,
      );

      expect(rows).toEqual([]);
    },
  );

  it.each([
    [
      "une tâche",
      "update tasks set workspace_id = $1 where id = $2",
      () => [f.workspaceA, t.taskB],
    ],
    [
      "un tag",
      "update tags set workspace_id = $1 where id = $2",
      () => [f.workspaceA, t.tagB],
    ],
    [
      "un lien",
      "update task_tags set workspace_id = $1 where task_id = $2",
      () => [f.workspaceA, t.taskB],
    ],
  ])(
    "déplacer %s de B vers A est refusé par les droits de colonne : aucun UPDATE de workspace_id",
    async (_label, sql, params) => {
      const move = asUser(f.userB, (db) => db.query(sql, params()));

      expect(await outcome(tagged(move))).toBe(GRANT_TAG);
    },
  );
});

describe("isolation de tasks : parente modifiable (drizzle/0008)", () => {
  // taskA est privée, les tâches de la fixture de B sont pro : une tâche privée est créée dans B, pour
  // que le refus vienne du workspace et non du côté (tasks_parent_fk porte les deux).
  /** Dans B : une tâche privée, puis son rattachement à `parentId`. */
  function attachPrivateTaskOfB(parentId: (db: PoolClient) => Promise<string>) {
    const insertPrivate = async (db: PoolClient) =>
      (
        await db.query(
          "insert into tasks (workspace_id, side, title, origin) values ($1, 'private', 'privée de B', 'app') returning id",
          [f.workspaceB],
        )
      ).rows[0].id as string;

    return outcome(
      tagged(
        asUser(f.userB, async (db) => {
          const child = await insertPrivate(db);
          const parent = await parentId(db);
          // WHERE sur workspace_id : c'est bien une ligne de B qui est modifiée.
          const result = await db.query(
            "update tasks set parent_id = $2 where id = $1 and workspace_id = $3",
            [child, parent, f.workspaceB],
          );
          if (result.rowCount !== 1) throw new Error("aucune ligne modifiée");
        }),
      ),
    );
  }

  it("rattacher une sous-tâche de B à une tâche de A est refusé (clé étrangère composite), à une tâche de B du même côté est accepté", async () => {
    const outcomes = {
      parentInA: await attachPrivateTaskOfB(async () => t.taskA),
      parentInB: await attachPrivateTaskOfB(async (db) => {
        const result = await db.query(
          "insert into tasks (workspace_id, side, title, origin) values ($1, 'private', 'parente de B', 'app') returning id",
          [f.workspaceB],
        );
        return result.rows[0].id as string;
      }),
    };

    expect(outcomes).toEqual({
      parentInA: FOREIGN_KEY_VIOLATION,
      parentInB: OK,
    });
  });
});

describe("limite documentée : espace de la sous-tâche non lié à celui de la parente", () => {
  // La FK parente porte (workspace_id, parent_id, side), pas context_id : en SQL direct, une
  // sous-tâche peut avoir un autre espace que sa parente (même workspace, même côté). Aucune fuite
  // entre workspaces. C'est mutations.ts (tâche 6) qui aligne l'espace de la sous-tâche sur la parente.

  /** Dans A : un second espace privé, et une sous-tâche de taskA (espace contextA) rangée dedans. */
  async function insertDivergentSubtask(db: PoolClient) {
    const otherContext = (
      await db.query(
        "insert into contexts (workspace_id, name, kind) values ($1, $2, 'private') returning id",
        [f.workspaceA, `autre-${f.run}`],
      )
    ).rows[0].id as string;
    await db.query(
      "insert into tasks (workspace_id, side, context_id, parent_id, title, origin) values ($1, 'private', $2, $3, 'écart', 'app')",
      [f.workspaceA, otherContext, t.taskA],
    );
    return otherContext;
  }

  it("une sous-tâche dans un autre espace que sa parente est acceptée par la base", async () => {
    const inserted = await asUser(f.userA, async (db) => {
      await insertDivergentSubtask(db);
      return countByWorkspace(db, "tasks", [f.workspaceA]);
    });

    expect(inserted).toBe(4);
  });

  it("dans cet état, changer le type de l'espace de la parente échoue (23503)", async () => {
    // ON UPDATE CASCADE fait passer la parente côté pro ; la sous-tâche, restée dans un espace
    // privé, garde le côté privé et sa FK parente (ON UPDATE NO ACTION) bloque la cascade.
    const change = asUser(f.userA, async (db) => {
      await insertDivergentSubtask(db);
      return db.query("update contexts set kind = 'pro' where id = $1", [
        f.contextA,
      ]);
    });

    expect(await rejectionTag(change)).toBe(FOREIGN_KEY_VIOLATION);
  });
});
