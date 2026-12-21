// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  findActiveTasks,
  trashAll,
  withE2eAccount,
} from "../../e2e/task-cleanup";
import { createTestUserDb } from "../factories/as-user";
import {
  createOwnerPool,
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../factories/core";
import { errorTag } from "../factories/error-tag";
import {
  insertTasks,
  insertTasksFixture,
  newTasksFixture,
  type TaskRow,
} from "../factories/tasks";

// Ménage des e2e en base (BRAIN-125) contre la branche Neon test : rôle app_backend (RLS active), fixture
// préparée et relue par le propriétaire.

// Plusieurs allers-retours Neon par `it` : même délai que src/modules/tasks/trash.test.ts.
vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "tests/e2e/task-cleanup-db.test.ts : DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = createOwnerPool(ownerUrl);
const db = createTestUserDb(backendUrl);
const f = newCoreFixture();
const t = newTasksFixture();

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  await insertTasksFixture(owner, f, t);
});

afterAll(async () => {
  try {
    await deleteCoreFixture(owner, f);
  } finally {
    await Promise.all([owner.end(), db.end()]);
  }
});

const addToA = (rows: TaskRow[]) =>
  insertTasks(owner, f.workspaceA, f.userA, rows);
const task = (title: string, over: Partial<TaskRow> = {}): TaskRow => ({
  side: "private",
  title,
  ...over,
});

async function deletedAtOf(id: string): Promise<string | null> {
  const { rows } = await owner.query<{ deleted_at: string | null }>(
    "select deleted_at::text as deleted_at from tasks where id = $1",
    [id],
  );
  return rows[0].deleted_at;
}

async function activeAmong(ids: string[]): Promise<string[]> {
  const { rows } = await owner.query<{ id: string }>(
    "select id from tasks where id = any($1) and deleted_at is null",
    [ids],
  );
  return rows.map((row) => row.id);
}

/** Exécute `fn` pendant qu'une autre connexion tient le verrou pris par `lock`, dans une transaction ouverte. */
async function whileHeld<T>(
  lock: string,
  params: string[],
  fn: () => Promise<T>,
): Promise<T> {
  const holder = createOwnerPool(ownerUrl!);
  try {
    const client = await holder.connect();
    try {
      await client.query("begin");
      await client.query(lock, params);
      return await fn();
    } finally {
      await client.query("rollback").catch(() => undefined);
      client.release(true);
    }
  } catch (error) {
    // `client.query` rend l'erreur brute du pilote : étiquette seulement.
    throw new Error(`Verrou de test en échec (${errorTag(error)}).`);
  } finally {
    await holder.end();
  }
}

const trash = (ids: string[]) =>
  db.asUser(f.userA, (tx) => trashAll(f.workspaceA, ids, tx));

describe("mise à la corbeille en un lot", () => {
  it("met tout le lot à la corbeille, doublons compris", async () => {
    const ids = await addToA([
      task("Lot 1"),
      task("Lot 2", { side: "pro", statusCategory: "completed" }),
    ]);

    const result = await trash([...ids, ids[0]]);

    expect(result).toEqual({ failed: [] });
    expect(await activeAmong(ids)).toEqual([]);
  });

  it("ignore une tâche inconnue, d'un autre workspace ou déjà à la corbeille", async () => {
    const before = await deletedAtOf(t.trashedTaskA);
    const [next] = await addToA([task("Après les ignorées")]);

    const result = await trash([randomUUID(), t.taskB, t.trashedTaskA, next]);

    expect(result).toEqual({ failed: [] });
    expect(await deletedAtOf(t.trashedTaskA)).toBe(before);
    expect(await deletedAtOf(t.taskB)).toBeNull();
    expect(await activeAmong([next])).toEqual([]);
  });

  it.each(["la parente d'abord", "la sous-tâche d'abord"])(
    "traite une famille présente dans le lot, %s",
    async (order) => {
      const [parent] = await addToA([task("Parente")]);
      const [child] = await addToA([task("Sous", { parentId: parent })]);
      const family = [parent, child];

      const result = await trash(
        order === "la parente d'abord" ? family : [child, parent],
      );

      expect(result).toEqual({ failed: [] });
      expect(await activeAmong(family)).toEqual([]);
    },
  );

  it("poursuit après une erreur SQL sur une tâche et liste celle qui reste", async () => {
    const ids = await addToA([task("Avant"), task("Tenue"), task("Après")]);

    // Ligne tenue par une autre connexion : le verrou de la tâche échoue (55P03) au bout du délai du ménage.
    const result = await whileHeld(
      "select 1 from tasks where id = $1 for update",
      [ids[1]],
      () => trash(ids),
    );

    expect(result.failed).toEqual([ids[1]]);
    expect(errorTag(result.cause)).toBe("55P03");
    expect(result.cause?.message).toBe("Erreur de base de données");
    expect(await activeAmong(ids)).toEqual([ids[1]]);
  });

  it("rend la main vite quand le verrou d'ordre du workspace est tenu, et liste tout le lot", async () => {
    const ids = await addToA([1, 2, 3, 4, 5].map((n) => task(`Bloquée ${n}`)));
    let elapsed = 0;

    // Même nom que lockBoardOrder (src/modules/tasks/mutations.ts) : chaque tâche du lot l'attend.
    const result = await whileHeld(
      "select pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`tasks.sort_key:${f.workspaceA}`],
      async () => {
        const start = Date.now();
        const outcome = await trash(ids);
        elapsed = Date.now() - start;
        return outcome;
      },
    );

    expect(result.failed).toEqual(ids);
    expect(errorTag(result.cause)).toBe("55P03");
    // Sans le délai raccourci après le premier échec : cinq attentes de 5 s.
    expect(elapsed).toBeLessThan(15_000);
  });
});

const find = (prefix: string, contains = "") =>
  db.asUser(f.userA, (tx) =>
    findActiveTasks(f.workspaceA, { prefix, contains }, tx),
  );

describe("restes d'un parcours interrompu", () => {
  it("trouve les deux côtés, terminées, annulées et sous-tâches sans échéance", async () => {
    const prefix = `Balai-${f.run}`;
    const [parent, ...others] = await addToA([
      task(`${prefix} privée`),
      task(`${prefix} pro`, { side: "pro" }),
      task(`${prefix} finie`, { statusCategory: "completed" }),
      task(`${prefix} annulée`, { statusCategory: "canceled" }),
    ]);
    const [child] = await addToA([
      task(`${prefix} sous`, { parentId: parent }),
    ]);

    const found = await find(prefix);

    expect(found.sort()).toEqual([parent, ...others, child].sort());
  });

  it("exclut la corbeille, un autre workspace et un préfixe non suivi d'une espace", async () => {
    const prefix = `Tri-${f.run}`;
    const [kept] = await addToA([
      task(`${prefix} gardée`),
      task(`${prefix} jetée`, { deletedAt: "2026-11-18T10:00:00Z" }),
      task(`${prefix}age collé`),
      task(`Pas ${prefix} au début`),
    ]);
    await insertTasks(owner, f.workspaceB, f.userB, [task(`${prefix} chez B`)]);

    expect(await find(prefix)).toEqual([kept]);
  });

  it("cherche la marque après le préfixe seulement", async () => {
    const prefix = `Marque-${f.run}`;
    const [marked] = await addToA([
      task(`${prefix} une abc12`),
      task(`${prefix} une autre`),
    ]);

    expect(await find(prefix, "abc12")).toEqual([marked]);
    expect(await find(prefix, prefix)).toEqual([]);
  });

  it("lit % et _ comme du texte, jamais comme un motif", async () => {
    const prefix = `100%_${f.run}`;
    const [literal] = await addToA([
      task(`${prefix} a_b%`),
      task(`100xx${f.run} a_b%`),
    ]);
    const [other] = await addToA([task(`${prefix} axbyz`)]);

    expect(await find(prefix, "a_b%")).toEqual([literal]);
    expect(await find(prefix, ".*")).toEqual([]);
    expect((await find(prefix)).sort()).toEqual([literal, other].sort());
  });
});

// De bout en bout : vraie vérification du jeton (clé de test), vraie identité, vraie transaction validée.
// Seuls les deux appels à Neon Auth (jeton et JWKS) sont remplacés.
describe("connexion du compte e2e", () => {
  const AUTH = "https://auth.example.test/neondb/auth";
  const ORIGIN = "https://auth.example.test";
  const EMAIL = "e2e@example.test";
  const page = {
    context: () => ({
      cookies: async () => [
        { name: "__Secure-neon-auth.session_token", value: "factice" },
      ],
    }),
  } as unknown as Page;

  async function signedInAs(email: string, userId = f.userA) {
    const { publicKey, privateKey } = await generateKeyPair("EdDSA");
    const jwk = { ...(await exportJWK(publicKey)), alg: "EdDSA", kid: "test" };
    const token = await new SignJWT({ email })
      .setProtectedHeader({ alg: "EdDSA", kid: "test" })
      .setSubject(userId)
      .setIssuer(ORIGIN)
      .setAudience(ORIGIN)
      .setExpirationTime("5m")
      .sign(privateKey);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) =>
        String(url).endsWith("/token")
          ? Response.json({ token })
          : Response.json({ keys: [jwk] }),
      ),
    );
    vi.stubEnv("NEON_AUTH_BASE_URL", AUTH);
    vi.stubEnv("NEON_AUTH_JWKS_URL", `${AUTH}/.well-known/jwks.json`);
    vi.stubEnv("NEON_AUTH_ISSUER", ORIGIN);
    vi.stubEnv("NEON_AUTH_AUDIENCE", ORIGIN);
    vi.stubEnv("E2E_USER_EMAIL", EMAIL);
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("écrit dans le workspace du compte et valide la transaction", async () => {
    await signedInAs(EMAIL);
    const [id] = await addToA([task("De bout en bout")]);

    const result = await withE2eAccount(page, async (tx, workspaceId) => {
      expect(workspaceId).toBe(f.workspaceA);
      return trashAll(workspaceId, [id], tx);
    });

    expect(result).toEqual({ failed: [] });
    expect(await activeAmong([id])).toEqual([]);
  });

  /** Message du refus, ou « resolved ». */
  const refusalOf = (promise: Promise<unknown>) =>
    promise.then(
      () => "resolved",
      (error: unknown) => (error as Error).message,
    );

  it("n'ouvre rien pour un autre compte que le compte e2e", async () => {
    await signedInAs("antoine@example.test");
    const work = vi.fn(async () => undefined);

    const message = await refusalOf(withE2eAccount(page, work));

    expect(message).toContain("E2E_USER_EMAIL");
    expect(work).not.toHaveBeenCalled();
  });

  it("dit que le compte n'a pas de workspace", async () => {
    await signedInAs(EMAIL, randomUUID());
    const work = vi.fn(async () => undefined);

    const message = await refusalOf(withE2eAccount(page, work));

    expect(message).toBe("Compte e2e sans workspace.");
    expect(work).not.toHaveBeenCalled();
  });
});
