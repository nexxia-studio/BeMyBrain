// @vitest-environment node
import { randomUUID } from "node:crypto";
import { type PoolClient } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createAsUser } from "../factories/backend-tx";
import {
  deleteCoreFixture,
  insertCoreFixture,
  insertDualMember,
  newCoreFixture,
} from "../factories/core";
import {
  CHECK_VIOLATION,
  FOREIGN_KEY_VIOLATION,
  GRANT_REFUSAL,
  OK,
  outcome,
  RLS_REFUSAL,
  tagged,
  UNIQUE_VIOLATION,
} from "../factories/refusal";
import {
  deleteShareLinkFixture,
  hashToken,
  insertShareLinkFixture,
  newShareLinkFixture,
  newToken,
} from "../factories/share-links";
import {
  deleteShoppingFixture,
  insertShoppingFixture,
  newShoppingFixture,
} from "../factories/shopping";
import { createTestPool } from "../factories/pool";

// Isolation et contraintes de shopping_share_links (drizzle/0012, ADR-002), en app_backend, claims posés à
// la main, AUCUN filtre applicatif. Chaque transaction d'app_backend est annulée ; les lignes de départ
// (propriétaire) partent avec deleteShareLinkFixture, deleteShoppingFixture puis deleteCoreFixture.
// Ces tests exigent la migration 0012 : rouges en local tant qu'elle n'est pas appliquée (jamais avant la
// fusion de sa PR, gotcha), verts sur la base éphémère de la CI.

vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "tests/db/isolation-share-links.test.ts : DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = createTestPool(ownerUrl, { max: 1, tagErrors: true });
const backend = createTestPool(backendUrl, { max: 2 });
const f = newCoreFixture();
const s = newShoppingFixture();
const l = newShareLinkFixture();
const BOTH = [f.workspaceA, f.workspaceB];

beforeAll(async () => {
  await tagged(
    (async () => {
      await insertCoreFixture(owner, f);
      await insertDualMember(owner, f);
      await insertShoppingFixture(owner, f, s);
      await insertShareLinkFixture(owner, f, s.listA, s.listB, l);
    })(),
  );
});

afterAll(async () => {
  try {
    await tagged(
      (async () => {
        await deleteShareLinkFixture(owner, f);
        await deleteShoppingFixture(owner, f);
        await deleteCoreFixture(owner, f);
      })(),
    );
  } finally {
    await Promise.all([owner.end(), backend.end()]);
  }
});

const rawAsUser = createAsUser(backend);
const asUser: typeof rawAsUser = (sub, run) => tagged(rawAsUser(sub, run));

const READABLE =
  "id, workspace_id, list_id, token_ciphertext, created_by_user_id, revoked_at, created_at, updated_at";

async function count(db: PoolClient, workspaceIds: string[]) {
  const result = await db.query(
    "select count(*)::int as n from shopping_share_links where workspace_id = any($1)",
    [workspaceIds],
  );
  return result.rows[0].n as number;
}

const INSERT_LINK =
  "insert into shopping_share_links (workspace_id, list_id, token_hash) values ($1, $2, $3)";

describe("shopping_share_links : isolation en lecture", () => {
  it("l'utilisateur de B ne lit aucun lien de A, sans claims on ne lit rien", async () => {
    const seen = {
      userBOnA: await asUser(f.userB, (db) => count(db, [f.workspaceA])),
      anonymous: await asUser(null, (db) => count(db, BOTH)),
    };

    expect(seen).toEqual({ userBOnA: 0, anonymous: 0 });
  });

  it("un membre de A lit les deux liens de A (actif et révoqué), pas celui de B", async () => {
    const ids = await asUser(f.userA2, async (db) =>
      (
        await db.query(
          `select id from shopping_share_links where workspace_id = any($1)`,
          [BOTH],
        )
      ).rows
        .map((row) => row.id)
        .sort(),
    );

    expect(ids).toEqual([l.linkA, l.revokedLinkA].sort());
  });

  it("les colonnes lisibles se lisent, le chiffré aussi (lecture du propriétaire du lien)", async () => {
    const rows = await asUser(
      f.userA,
      async (db) =>
        (
          await db.query(
            `select ${READABLE} from shopping_share_links where id = $1`,
            [l.linkA],
          )
        ).rows,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].token_ciphertext).toBe("v1.test");
  });
});

describe("shopping_share_links : token_hash jamais lisible par app_backend", () => {
  it.each([
    ["select token_hash", "select token_hash from shopping_share_links"],
    ["select *", "select * from shopping_share_links"],
    [
      "where sur token_hash",
      "select id from shopping_share_links where token_hash = 'x'",
    ],
    [
      "returning token_hash",
      "update shopping_share_links set revoked_at = now() where id = $1 returning token_hash",
    ],
  ])("%s est refusé (droit de colonne)", async (_label, sql) => {
    const read = asUser(f.userA, (db) =>
      db.query(sql, sql.includes("$1") ? [l.linkA] : []),
    );

    expect(await outcome(read)).toBe(GRANT_REFUSAL);
  });
});

describe("shopping_share_links : écriture", () => {
  it("l'utilisateur de B ne crée pas de lien dans A (RLS) ; un membre de A, si", async () => {
    // La liste de A porte déjà un lien actif : on le révoque dans la même transaction avant d'insérer, pour
    // que l'index unique ne gêne pas. Ordre d'évaluation : WITH CHECK de la policy d'insertion d'abord,
    // puis les index uniques ; userB est donc refusé par la RLS sans que l'index n'entre en jeu.
    const attempt = (sub: string) =>
      outcome(
        asUser(sub, async (db) => {
          await db.query(
            "update shopping_share_links set revoked_at = now() where id = $1",
            [l.linkA],
          );
          await db.query(INSERT_LINK, [
            f.workspaceA,
            s.listA,
            hashToken(newToken()),
          ]);
        }),
      );

    const outcomes = { userB: await attempt(f.userB) };
    const memberOfA = await attempt(f.userA2);

    // userB : la mise à jour ne touche rien (RLS filtre), puis l'insertion est refusée par la policy.
    expect(outcomes.userB).toBe(RLS_REFUSAL);
    expect(memberOfA).toBe(OK);
  });

  it("created_by_user_id est l'utilisateur connecté (défaut de la base), pas un autre", async () => {
    const createdBy = await asUser(f.userA2, async (db) => {
      await db.query(
        "update shopping_share_links set revoked_at = now() where id = $1",
        [l.linkA],
      );
      return (
        await db.query(`${INSERT_LINK} returning created_by_user_id`, [
          f.workspaceA,
          s.listA,
          hashToken(newToken()),
        ])
      ).rows[0].created_by_user_id as string;
    });

    expect(createdBy).toBe(f.userA2);
  });

  it("un lien sur la liste d'un autre workspace est refusé par la clé étrangère composite", async () => {
    const attempt = outcome(
      asUser(f.userA, (db) =>
        db.query(INSERT_LINK, [f.workspaceA, s.listB, hashToken(newToken())]),
      ),
    );

    expect(await attempt).toBe(FOREIGN_KEY_VIOLATION);
  });

  it("un membre de A visant la liste de B, qui porte un lien actif, reçoit 23503 et non 23505 (pas d'oracle)", async () => {
    // La liste de B a un lien actif (l.linkB) : l'index unique partiel est sur (workspace_id, list_id),
    // donc la ligne (A, listB) n'entre jamais en collision avec lui ; seule la FK composite la refuse.
    const active = await owner.query(
      "select count(*)::int as n from shopping_share_links where list_id = $1 and revoked_at is null",
      [s.listB],
    );
    const attempt = outcome(
      asUser(f.userA, (db) =>
        db.query(INSERT_LINK, [f.workspaceA, s.listB, hashToken(newToken())]),
      ),
    );

    expect(active.rows[0].n).toBe(1);
    expect(await attempt).toBe(FOREIGN_KEY_VIOLATION);
  });

  it("un second lien actif pour la même liste est refusé (index unique partiel)", async () => {
    const attempt = outcome(
      asUser(f.userA, (db) =>
        db.query(INSERT_LINK, [f.workspaceA, s.listA, hashToken(newToken())]),
      ),
    );

    expect(await attempt).toBe(UNIQUE_VIOLATION);
  });

  it("après révocation, un nouveau lien actif est accepté ; le lien révoqué reste en base", async () => {
    const seen = await asUser(f.userA, async (db) => {
      await db.query(
        "update shopping_share_links set revoked_at = now() where id = $1",
        [l.linkA],
      );
      await db.query(INSERT_LINK, [
        f.workspaceA,
        s.listA,
        hashToken(newToken()),
      ]);
      return (
        await db.query(
          "select count(*)::int as n from shopping_share_links where list_id = $1 and revoked_at is null",
          [s.listA],
        )
      ).rows[0].n as number;
    });

    expect(seen).toBe(1);
  });

  it("token_hash est unique", async () => {
    // Le lien actif de A est révoqué d'abord pour que seule l'unicité du hachage puisse échouer.
    const attempt = outcome(
      asUser(f.userA, async (db) => {
        await db.query(
          "update shopping_share_links set revoked_at = now() where id = $1",
          [l.linkA],
        );
        await db.query(INSERT_LINK, [f.workspaceA, s.listA, l.hashA]);
      }),
    );

    expect(await attempt).toBe(UNIQUE_VIOLATION);
  });

  it.each([
    ["trop court", "abc"],
    ["majuscules", "A".repeat(64)],
    ["hors hexadécimal", "g".repeat(64)],
  ])("token_hash %s est refusé (CHECK)", async (_label, hash) => {
    const attempt = outcome(
      asUser(f.userA, async (db) => {
        await db.query(
          "update shopping_share_links set revoked_at = now() where id = $1",
          [l.linkA],
        );
        await db.query(INSERT_LINK, [f.workspaceA, s.listA, hash]);
      }),
    );

    expect(await attempt).toBe(CHECK_VIOLATION);
  });

  it.each([
    ["created_by_user_id", "created_by_user_id"],
    ["revoked_at", "revoked_at"],
  ])(
    "app_backend ne peut pas poser %s à la création (droit de colonne)",
    async (_label, column) => {
      const value = column === "revoked_at" ? "now()" : "gen_random_uuid()";
      const attempt = outcome(
        asUser(f.userA, (db) =>
          db.query(
            `insert into shopping_share_links (workspace_id, list_id, token_hash, ${column}) values ($1, $2, $3, ${value})`,
            [f.workspaceA, s.listA, hashToken(newToken())],
          ),
        ),
      );

      expect(await attempt).toBe(GRANT_REFUSAL);
    },
  );

  it("app_backend peut poser l'id du lien (posé par le serveur, AAD du chiffrement) ; une collision est refusée en 23505", async () => {
    const id = randomUUID();
    const revokeActive = (db: {
      query: (sql: string, params: unknown[]) => Promise<unknown>;
    }) =>
      db.query(
        "update shopping_share_links set revoked_at = now() where workspace_id = $1 and revoked_at is null",
        [f.workspaceA],
      );
    const insertWithId = (
      db: { query: (sql: string, params: unknown[]) => Promise<unknown> },
      hash: string,
    ) =>
      db.query(
        "insert into shopping_share_links (id, workspace_id, list_id, token_hash) values ($1, $2, $3, $4)",
        [id, f.workspaceA, s.listA, hash],
      );

    // asUser annule sa transaction : la collision se prouve dans UNE transaction, lien précédent révoqué entre
    // les deux insertions (sinon l'index du lien actif refuserait aussi, pour une autre raison).
    const single = outcome(
      asUser(f.userA, async (db) => {
        await revokeActive(db);
        await insertWithId(db, hashToken(newToken()));
      }),
    );
    const twice = outcome(
      asUser(f.userA, async (db) => {
        await revokeActive(db);
        await insertWithId(db, hashToken(newToken()));
        await revokeActive(db);
        await insertWithId(db, hashToken(newToken()));
      }),
    );

    expect(await single).toBe("ok");
    expect(await twice).toBe(UNIQUE_VIOLATION);
  });
});

describe("shopping_share_links : révocation", () => {
  it("l'utilisateur de B ne révoque pas le lien de A (aucune ligne touchée) ; un membre de A, si, à l'heure de la base", async () => {
    const revoke = (sub: string) =>
      asUser(
        sub,
        async (db) =>
          (
            await db.query(
              "update shopping_share_links set revoked_at = now() - interval '1 day' where id = $1 returning (revoked_at > now() - interval '1 minute') as fresh",
              [l.linkA],
            )
          ).rows,
      );

    expect({
      userB: await revoke(f.userB),
      memberOfA: await revoke(f.userA2),
    }).toEqual({ userB: [], memberOfA: [{ fresh: true }] });
  });

  it("un lien révoqué ne ressuscite pas, et la date ne se repose ni ne s'efface", async () => {
    const attempt = (set: string) =>
      outcome(
        asUser(f.userA, (db) =>
          db.query(`update shopping_share_links set ${set} where id = $1`, [
            l.revokedLinkA,
          ]),
        ),
      );

    expect({
      unrevoke: await attempt("revoked_at = null"),
      rewrite: await attempt("revoked_at = now()"),
    }).toEqual({ unrevoke: CHECK_VIOLATION, rewrite: CHECK_VIOLATION });
  });

  it.each([
    ["token_hash", "token_hash = repeat('a', 64)"],
    ["token_ciphertext", "token_ciphertext = 'v1.autre'"],
    ["list_id", "list_id = list_id"],
    ["workspace_id", "workspace_id = workspace_id"],
    ["created_by_user_id", "created_by_user_id = created_by_user_id"],
    ["updated_at", "updated_at = now()"],
  ])(
    "app_backend ne peut pas modifier %s (droit de colonne)",
    async (_c, set) => {
      const attempt = outcome(
        asUser(f.userA, (db) =>
          db.query(`update shopping_share_links set ${set} where id = $1`, [
            l.linkA,
          ]),
        ),
      );

      expect(await attempt).toBe(GRANT_REFUSAL);
    },
  );

  it("personne ne supprime un lien (aucun droit DELETE)", async () => {
    const attempt = outcome(
      asUser(f.userA, (db) =>
        db.query("delete from shopping_share_links where id = $1", [l.linkA]),
      ),
    );

    expect(await attempt).toBe(GRANT_REFUSAL);
  });

  it("updated_at est posé par la base à la révocation", async () => {
    const row = await asUser(
      f.userA,
      async (db) =>
        (
          await db.query(
            "update shopping_share_links set revoked_at = now() where id = $1 returning updated_at is not null as stamped",
            [l.linkA],
          )
        ).rows[0],
    );

    expect(row.stamped).toBe(true);
  });
});

describe("shopping_lists.channel_id : changé par la base à la demande d'un membre", () => {
  const rotate = (sub: string, value: string) =>
    asUser(
      sub,
      async (db) =>
        (
          await db.query(
            `with before as (select channel_id from shopping_lists where id = $1)
             update shopping_lists set channel_id = ${value} where id = $1
             returning channel_id <> (select channel_id from before) as changed, channel_id::text as now`,
            [s.listA],
          )
        ).rows,
    );

  it("un membre de A obtient un nouveau channel_id, jamais la valeur qu'il a écrite", async () => {
    const forced = "00000000-0000-4000-8000-000000000001";

    const rows = await rotate(f.userA2, `'${forced}'`);

    expect(rows).toHaveLength(1);
    expect(rows[0].changed).toBe(true);
    expect(rows[0].now).not.toBe(forced);
  });

  it("l'utilisateur de B ne change pas le channel_id de A (aucune ligne touchée)", async () => {
    expect(await rotate(f.userB, "gen_random_uuid()")).toEqual([]);
  });

  it("copier le channel_id d'une autre liste ne donne pas ce canal", async () => {
    const [channelB] = (
      await tagged(
        owner.query(
          "select channel_id::text as c from shopping_lists where id = $1",
          [s.listB],
        ),
      )
    ).rows;

    const rows = await rotate(f.userA, `'${channelB.c}'`);

    expect(rows[0].now).not.toBe(channelB.c);
  });

  it("une mise à jour qui laisse channel_id inchangé le garde", async () => {
    const same = await asUser(
      f.userA,
      async (db) =>
        (
          await db.query(
            `with before as (select channel_id from shopping_lists where id = $1)
           update shopping_lists set channel_id = channel_id where id = $1
           returning channel_id = (select channel_id from before) as same`,
            [s.listA],
          )
        ).rows[0].same as boolean,
    );

    expect(same).toBe(true);
  });
});

describe("app.shopping_list_lock_key", () => {
  it("renvoie la clé de verrou historique de lockList", async () => {
    const row = await asUser(
      f.userA,
      async (db) =>
        (
          await db.query(
            `select app.shopping_list_lock_key($1::uuid) = hashtextextended('shopping.list:' || $1, 0) as same`,
            [s.listA],
          )
        ).rows[0],
    );

    expect(row).toEqual({ same: true });
  });
});
