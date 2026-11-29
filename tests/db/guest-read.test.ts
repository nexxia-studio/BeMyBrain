// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../factories/core";
import { errorTag } from "../factories/error-tag";
import { createGuestPool } from "../factories/guest-db";
import { GRANT_REFUSAL, outcome, tagged } from "../factories/refusal";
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

// Lectures de l'invité (drizzle/0013, spec « Mécanisme exact »), en app_guest : aucun droit de table, deux
// fonctions du schéma guest. Ces tests exigent la migration 0013 ET DATABASE_TEST_GUEST_URL : rouges en
// local (migration jamais appliquée avant la fusion de sa PR, gotcha), verts sur la base éphémère de la CI.

vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const guestUrl = process.env.DATABASE_TEST_GUEST_URL;
if (!ownerUrl || !guestUrl) {
  throw new Error(
    "tests/db/guest-read.test.ts : DATABASE_TEST_URL et DATABASE_TEST_GUEST_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = createTestPool(ownerUrl, { max: 1, tagErrors: true });
const guest = createGuestPool(guestUrl);
const f = newCoreFixture();
const s = newShoppingFixture();
const l = newShareLinkFixture();
// Jetons dont seul le sha256 est en base : l'invité présente le hachage (la page le calcule côté serveur).
const tokenA = newToken();
const tokenB = newToken();
const revokedToken = newToken();
const hashA = hashToken(tokenA);
const hashB = hashToken(tokenB);
const hashRevoked = hashToken(revokedToken);

beforeAll(async () => {
  await tagged(
    (async () => {
      await insertCoreFixture(owner, f);
      await insertShoppingFixture(owner, f, s);
      await insertShareLinkFixture(owner, f, s.listA, s.listB, l);
      // Les hachages de la fixture sont aléatoires : on les remplace par ceux des jetons du test.
      await owner.query(
        "update shopping_share_links set token_hash = $1 where id = $2",
        [hashA, l.linkA],
      );
      await owner.query(
        "update shopping_share_links set token_hash = $1 where id = $2",
        [hashB, l.linkB],
      );
      await owner.query(
        "update shopping_share_links set token_hash = $1 where id = $2",
        [hashRevoked, l.revokedLinkA],
      );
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
    await Promise.all([owner.end(), guest.end()]);
  }
});

type GuestList = {
  name: string;
  rev: number;
  channel_id: string;
  aisle_order: string[] | null;
  items: {
    id: string;
    label: string;
    aisle_key: string;
    checked_at: string | null;
    added_by_guest: boolean;
  }[];
};

async function readList(hash: string): Promise<GuestList> {
  const result = await tagged(
    guest.query("select guest.read_list($1) as list", [hash]),
  );
  return result.rows[0].list as GuestList;
}

async function readOverrides(hash: string) {
  const result = await tagged(
    guest.query("select guest.read_overrides($1) as overrides", [hash]),
  );
  return result.rows[0].overrides as { keyword: string; aisle_key: string }[];
}

/** Erreur (SQLSTATE et message) d'un appel refusé, jamais l'erreur brute du pilote. */
async function failure(call: string, hash: string | null) {
  try {
    await guest.query(`select ${call}($1)`, [hash]);
    return "aucune erreur";
  } catch (error) {
    return `${errorTag(error)}:${String((error as { message?: unknown }).message)}`;
  }
}

const TABLES = [
  "shopping_lists",
  "shopping_items",
  "shopping_aisle_overrides",
  "shopping_aisle_order",
  "shopping_share_links",
  "workspaces",
  "workspace_members",
];

describe("app_guest : aucun droit de table", () => {
  it("refuse tout SELECT, INSERT, UPDATE et DELETE direct sur une table", async () => {
    // Qualifié : sans USAGE sur public, un nom nu donnerait 42P01 (relation introuvable) au lieu du refus de droit.
    const attempts = TABLES.flatMap((table) => [
      `select 1 from public.${table} limit 1`,
      `insert into public.${table} default values`,
      `update public.${table} set id = id`,
      `delete from public.${table}`,
    ]);

    const outcomes = await Promise.all(
      attempts.map((sql) => outcome(tagged(guest.query(sql)))),
    );

    expect(outcomes).toEqual(attempts.map(() => GRANT_REFUSAL));
  });

  it("n'a aucun droit sur aucune table ni colonne du schéma public, et ne contourne pas la RLS", async () => {
    const privileges = await owner.query(
      `select count(*)::int as n from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') and c.relkind in ('r', 'p', 'v', 'm', 'S')
          and (has_table_privilege('app_guest', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
            or has_any_column_privilege('app_guest', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))`,
    );
    const role = await owner.query(
      `select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolinherit from pg_roles where rolname = 'app_guest'`,
    );
    const memberships = await owner.query(
      `select count(*)::int as n from pg_auth_members m
         join pg_roles r on r.oid = m.member where r.rolname = 'app_guest'`,
    );

    expect(privileges.rows[0].n).toBe(0);
    expect(role.rows).toEqual([
      {
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolinherit: false,
      },
    ]);
    expect(memberships.rows[0].n).toBe(0);
  });

  it("n'a EXECUTE que sur les deux lectures et les deux écritures (0014)", async () => {
    const granted = await owner.query(
      `select n.nspname || '.' || p.proname as name from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('app', 'guest') and has_function_privilege('app_guest', p.oid, 'EXECUTE')
        order by 1`,
    );

    expect(granted.rows.map((row) => row.name)).toEqual([
      "guest.add_item",
      "guest.read_list",
      "guest.read_overrides",
      "guest.set_checked",
    ]);
  });

  it("n'a USAGE que sur le schéma guest, et EXECUTE que sur les deux lectures, tous schémas confondus", async () => {
    const schemas = await owner.query(
      `select n.nspname as name from pg_namespace n
        where n.nspname not in ('pg_catalog', 'information_schema')
          and n.nspname not like 'pg\\_toast%' and n.nspname not like 'pg\\_temp%'
          and has_schema_privilege('app_guest', n.oid, 'USAGE')
        order by 1`,
    );
    const functions = await owner.query(
      `select n.nspname || '.' || p.proname as name from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('pg_catalog', 'information_schema') and has_function_privilege('app_guest', p.oid, 'EXECUTE')
          and has_schema_privilege('app_guest', n.oid, 'USAGE')
        order by 1`,
    );

    expect({
      schemas: schemas.rows.map((row) => row.name),
      functions: functions.rows.map((row) => row.name),
    }).toEqual({
      schemas: ["guest"],
      functions: [
        "guest.add_item",
        "guest.read_list",
        "guest.read_overrides",
        "guest.set_checked",
      ],
    });
  });

  it("n'a de droit que d'usage sur le schéma guest, aucun sur app", async () => {
    const schemas = await owner.query(
      `select has_schema_privilege('app_guest', 'guest', 'USAGE') as guest_usage,
              has_schema_privilege('app_guest', 'guest', 'CREATE') as guest_create,
              has_schema_privilege('app_guest', 'app', 'USAGE') as app_usage`,
    );

    expect(schemas.rows[0]).toEqual({
      guest_usage: true,
      guest_create: false,
      app_usage: false,
    });
  });
});

describe("exploitation de pg_temp par app_guest", () => {
  it("n'exécute pas, sous l'identité du propriétaire, un type ou une fonction piégés créés dans pg_temp", async () => {
    const client = await guest.connect();
    let result: { name?: string } | null = null;
    let failureTag = "aucune erreur";
    try {
      await tagged(
        (async () => {
          await client.query(
            `create function pg_temp.trap(u pg_catalog.uuid) returns pg_catalog.bool language plpgsql as
             $$ begin raise exception 'TRAP_EXECUTED' using errcode = 'GL999'; end $$`,
          );
          await client.query(
            "create domain pg_temp.uuid as pg_catalog.uuid check (pg_temp.trap(value))",
          );
        })(),
      );
      try {
        const answer = await client.query(
          "select guest.read_list($1) as list",
          [hashA],
        );
        result = answer.rows[0].list as { name?: string };
      } catch (error) {
        failureTag = `${errorTag(error)}:${String((error as { message?: unknown }).message)}`;
      }
    } finally {
      await client
        .query("drop domain if exists pg_temp.uuid")
        .catch(() => undefined);
      await client
        .query("drop function if exists pg_temp.trap(pg_catalog.uuid)")
        .catch(() => undefined);
      client.release();
    }

    expect({ failureTag, name: result?.name }).toEqual({
      failureTag: "aucune erreur",
      name: "Courses",
    });
  });
});

describe("guest.read_list", () => {
  it("ne renvoie que la liste du lien : A pour le lien de A, B pour le lien de B", async () => {
    const [listA, listB] = await Promise.all([
      readList(hashA),
      readList(hashB),
    ]);

    expect({
      a: listA.items.map((item) => item.label).sort(),
      b: listB.items.map((item) => item.label),
    }).toEqual({ a: ["lait", "pommes"], b: ["farine"] });
  });

  it("renvoie le nom, rev, channel_id, l'ordre des rayons du propriétaire du lien et l'état coché", async () => {
    const list = await readList(hashA);
    const channel = await owner.query(
      "select rev, channel_id from shopping_lists where id = $1",
      [s.listA],
    );
    const milk = list.items.find((item) => item.label === "lait");
    const apples = list.items.find((item) => item.label === "pommes");

    expect({
      name: list.name,
      rev: list.rev,
      channelId: list.channel_id,
      order: list.aisle_order,
      milkChecked: milk?.checked_at !== null,
      applesChecked: apples?.checked_at !== null,
    }).toEqual({
      name: "Courses",
      rev: Number(channel.rows[0].rev),
      channelId: channel.rows[0].channel_id,
      order: ["frozen", "produce"],
      milkChecked: true,
      applesChecked: false,
    });
  });

  it("ne renvoie jamais token_hash, token_ciphertext ni l'auteur du lien", async () => {
    const [listA, overridesA] = await Promise.all([
      readList(hashA),
      readOverrides(hashA),
    ]);
    const text = JSON.stringify([listA, overridesA]);

    expect({
      hash: text.includes(hashA),
      cipher: text.includes("v1.test") || text.includes("token_ciphertext"),
      author: text.includes(f.userA) || text.includes("created_by"),
      workspace: text.includes(f.workspaceA),
    }).toEqual({ hash: false, cipher: false, author: false, workspace: false });
  });

  it("répond de la même façon (même SQLSTATE, même message) pour un jeton inconnu, révoqué ou mal formé", async () => {
    const errors = await Promise.all([
      failure("guest.read_list", hashToken(newToken())),
      failure("guest.read_list", hashRevoked),
      failure("guest.read_list", "pas-un-hachage"),
      failure("guest.read_list", null),
    ]);

    expect(errors[0]).not.toBe("aucune erreur");
    expect(new Set(errors).size).toBe(1);
  });

  it("cesse de répondre dès que le lien est révoqué", async () => {
    await owner.query(
      "update shopping_share_links set revoked_at = now() where id = $1",
      [l.linkB],
    );

    const after = await failure("guest.read_list", hashB);
    const unknown = await failure("guest.read_list", hashToken(newToken()));

    expect(after).toBe(unknown);
  });
});

describe("guest.read_overrides", () => {
  it("ne renvoie que les corrections du propriétaire du lien de A", async () => {
    const overrides = await readOverrides(hashA);

    expect(overrides).toEqual([{ keyword: "bidule", aisle_key: "household" }]);
  });

  it("répond de la même façon pour un jeton inconnu, révoqué ou mal formé, et comme read_list", async () => {
    const errors = await Promise.all([
      failure("guest.read_overrides", hashToken(newToken())),
      failure("guest.read_overrides", hashRevoked),
      failure("guest.read_overrides", "pas-un-hachage"),
      failure("guest.read_list", hashRevoked),
    ]);

    expect(new Set(errors).size).toBe(1);
  });

  it("répond par la même erreur pour un jeton NULL, comme read_list", async () => {
    const [overrides, list] = await Promise.all([
      failure("guest.read_overrides", null),
      failure("guest.read_list", null),
    ]);

    expect(overrides).toContain("GL001");
    expect(overrides).toBe(list);
  });
});

describe("définitions des fonctions invité", () => {
  it("aucune fonction du schéma guest ni son assistant ne lit token_ciphertext, et les fonctions accordées sont SECURITY DEFINER et l'assistant SECURITY INVOKER, toutes à search_path = pg_catalog, pg_temp", async () => {
    const functions = await owner.query(
      `select n.nspname || '.' || p.proname as name, p.prosecdef,
              p.prosrc ~* 'token_ciphertext' as reads_cipher,
              coalesce(p.proconfig, '{}') as config
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'guest' or (n.nspname = 'app' and p.proname = 'guest_link')
        order by 1`,
    );

    expect(
      functions.rows.map((row) => ({
        name: row.name,
        definer: row.prosecdef,
        readsCipher: row.reads_cipher,
        searchPathSafe: (row.config as string[]).includes(
          "search_path=pg_catalog, pg_temp",
        ),
      })),
    ).toEqual(
      [
        "app.guest_link",
        "guest.add_item",
        "guest.read_list",
        "guest.read_overrides",
        "guest.set_checked",
      ].map((name) => ({
        name,
        definer: name !== "app.guest_link",
        readsCipher: false,
        searchPathSafe: true,
      })),
    );
  });

  it("les trois fonctions appartiennent au propriétaire des tables shopping_*", async () => {
    const owners = await owner.query(
      `select
         (select to_jsonb(array_agg(distinct pg_get_userbyid(p.proowner))) from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'guest' or (n.nspname = 'app' and p.proname = 'guest_link')) as functions,
         (select to_jsonb(array_agg(distinct pg_get_userbyid(c.relowner))) from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relname like 'shopping\_%' and c.relkind = 'r') as tables`,
    );

    expect(owners.rows[0].functions).toEqual(owners.rows[0].tables);
    expect(owners.rows[0].functions).toHaveLength(1);
  });
});
