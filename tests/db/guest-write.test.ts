// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { addItem } from "../../src/modules/shopping/mutations";
import { createTestUserDb } from "../factories/as-user";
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

// Écritures de l'invité (drizzle/0014), en app_guest. Ces tests exigent la migration 0014 ET
// DATABASE_TEST_GUEST_URL : rouges en local (migration jamais appliquée avant la fusion de sa PR, gotcha),
// verts sur la base éphémère de la CI.

vi.setConfig({ testTimeout: 30_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const guestUrl = process.env.DATABASE_TEST_GUEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !guestUrl || !backendUrl) {
  throw new Error(
    "tests/db/guest-write.test.ts : DATABASE_TEST_URL, DATABASE_TEST_GUEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = createTestPool(ownerUrl, { max: 2, tagErrors: true });
owner.on("error", () => {});
const guest = createGuestPool(guestUrl);
const db = createTestUserDb(backendUrl);

// Un scénario (workspaces, listes, liens) par groupe de tests : les plafonds et le débit se comptent par liste.
type Scenario = {
  core: ReturnType<typeof newCoreFixture>;
  shopping: ReturnType<typeof newShoppingFixture>;
  links: ReturnType<typeof newShareLinkFixture>;
  hash: string;
  revokedHash: string;
  hashB: string;
};

const scenarios: Scenario[] = [];

async function createScenario(): Promise<Scenario> {
  const core = newCoreFixture();
  const shopping = newShoppingFixture();
  const links = newShareLinkFixture();
  const token = newToken();
  const revokedToken = newToken();
  const tokenB = newToken();
  const scenario: Scenario = {
    core,
    shopping,
    links,
    hash: hashToken(token),
    revokedHash: hashToken(revokedToken),
    hashB: hashToken(tokenB),
  };
  scenarios.push(scenario);
  await tagged(
    (async () => {
      await insertCoreFixture(owner, core);
      await insertShoppingFixture(owner, core, shopping);
      await insertShareLinkFixture(
        owner,
        core,
        shopping.listA,
        shopping.listB,
        links,
      );
      for (const [id, hash] of [
        [links.linkA, scenario.hash],
        [links.revokedLinkA, scenario.revokedHash],
        [links.linkB, scenario.hashB],
      ] as const) {
        await owner.query(
          "update shopping_share_links set token_hash = $1 where id = $2",
          [hash, id],
        );
      }
    })(),
  );
  return scenario;
}

afterAll(async () => {
  try {
    await tagged(
      (async () => {
        for (const s of scenarios) {
          await deleteShareLinkFixture(owner, s.core);
          await deleteShoppingFixture(owner, s.core);
          await deleteCoreFixture(owner, s.core);
        }
      })(),
    );
  } finally {
    await Promise.all([owner.end(), guest.end()]);
  }
}, 120_000); // nettoyage de nombreux scénarios sur la base éphémère de la CI (environ 5 fois plus lente)

/** Résultat d'un appel : la valeur JSON, ou « SQLSTATE:message » sans valeur du pilote. */
async function call(sqlText: string, params: unknown[]) {
  try {
    const result = await guest.query(sqlText, params);
    return { ok: true as const, value: result.rows[0].result as unknown };
  } catch (error) {
    // Le message n'est gardé que pour nos SQLSTATE GL* (messages fixes) ; toute autre erreur n'est que son étiquette.
    const tag = errorTag(error);
    return {
      ok: false as const,
      error: tag.startsWith("GL")
        ? `${tag}:${String((error as { message?: unknown }).message)}`
        : tag,
    };
  }
}

const addGuest = (hash: string | null, label: string | null, aisle = "other") =>
  call("select guest.add_item($1, $2, $3) as result", [hash, label, aisle]);

const setChecked = (
  hash: string | null,
  itemId: string | null,
  checked: boolean | null,
) =>
  call("select guest.set_checked($1, $2, $3) as result", [
    hash,
    itemId,
    checked,
  ]);

/** Nombre d'appels en attente du verrou consultatif de la liste (clé partagée app.shopping_list_lock_key). */
async function waitForLockWaiters(listId: string, expected: number) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { rows } = await owner.query<{ n: string }>(
      `select count(*)::text as n from pg_locks l
        where l.locktype = 'advisory' and not l.granted
          and ((l.classid::bigint << 32) | l.objid::bigint) = app.shopping_list_lock_key($1::uuid)`,
      [listId],
    );
    if (Number(rows[0]!.n) >= expected) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("appels jamais en attente du verrou de la liste");
}

/**
 * Le propriétaire tient le verrou de la liste sur une connexion, lance les appels (ils attendent), exécute
 * `during`, puis relâche : déterministe, aucun délai fixe entre les appels.
 */
async function whileListLocked<T>(
  listId: string,
  calls: (() => Promise<T>)[],
  during: () => Promise<void> = async () => {},
): Promise<T[]> {
  const holder = await owner.connect();
  try {
    await holder.query(
      "select pg_advisory_lock(app.shopping_list_lock_key($1::uuid))",
      [listId],
    );
    const pending = calls.map((run) => run());
    await waitForLockWaiters(listId, calls.length);
    await during();
    await holder.query(
      "select pg_advisory_unlock(app.shopping_list_lock_key($1::uuid))",
      [listId],
    );
    return await Promise.all(pending);
  } finally {
    // true : la connexion est fermée, donc le verrou de session est libéré même si le test a échoué.
    holder.release(true);
  }
}

async function listState(listId: string) {
  const { rows } = await owner.query<{
    rev: string;
    items: string;
    guest_items: string;
  }>(
    `select l.rev::text as rev,
            (select count(*) from shopping_items i where i.list_id = l.id)::text as items,
            (select count(*) from shopping_items i where i.list_id = l.id and i.added_by_guest)::text as guest_items
       from shopping_lists l where l.id = $1`,
    [listId],
  );
  return {
    rev: Number(rows[0]!.rev),
    items: Number(rows[0]!.items),
    guestItems: Number(rows[0]!.guest_items),
  };
}

/** Insère `count` articles à l'état voulu, par le propriétaire (aucun passage par la fonction testée). */
async function fillList(
  s: Scenario,
  count: number,
  options: { guest?: boolean; ageMinutes?: number } = {},
) {
  await owner.query(
    `insert into shopping_items (workspace_id, list_id, label, aisle_key, added_by_guest, created_at)
     select $1, $2, 'rempli ' || g, 'other', $3, now() - ($4::int * interval '1 minute')
       from generate_series(1, $5) g`,
    [
      s.core.workspaceA,
      s.shopping.listA,
      options.guest ?? false,
      options.ageMinutes ?? 0,
      count,
    ],
  );
}

describe("guest.add_item et guest.set_checked : cas nominal", () => {
  let s: Scenario;
  beforeAll(async () => {
    s = await createScenario();
  });

  it("l'invité ajoute un article : added_by_guest, rayon donné, rev + 1, workspace et liste du lien", async () => {
    const before = await listState(s.shopping.listA);

    const added = await addGuest(
      s.hash,
      "  Pâtes   complètes ",
      "pantrySavory",
    );

    expect(added.ok).toBe(true);
    const value = added.ok
      ? (added.value as {
          id: string;
          label: string;
          aisle_key: string;
          rev: number;
        })
      : null;
    const row = await owner.query(
      `select workspace_id, list_id, label, aisle_key, added_by_guest, aisle_pinned, checked_at
         from shopping_items where id = $1`,
      [value?.id],
    );
    expect({
      label: value?.label,
      rev: value?.rev,
      row: row.rows[0],
      state: await listState(s.shopping.listA),
    }).toEqual({
      label: "Pâtes complètes",
      rev: before.rev + 1,
      row: {
        workspace_id: s.core.workspaceA,
        list_id: s.shopping.listA,
        label: "Pâtes complètes",
        aisle_key: "pantrySavory",
        added_by_guest: true,
        aisle_pinned: false,
        checked_at: null,
      },
      state: {
        rev: before.rev + 1,
        items: before.items + 1,
        guestItems: before.guestItems + 1,
      },
    });
  });

  it("l'invité coche puis décoche un article de la liste du lien, rev + 1 à chaque fois", async () => {
    const before = await listState(s.shopping.listA);

    const checked = await setChecked(s.hash, s.shopping.itemA, true);
    const afterCheck = await owner.query(
      "select checked_at is not null as checked from shopping_items where id = $1",
      [s.shopping.itemA],
    );
    const unchecked = await setChecked(s.hash, s.shopping.itemA, false);
    const afterUncheck = await owner.query(
      "select checked_at is not null as checked from shopping_items where id = $1",
      [s.shopping.itemA],
    );

    expect({
      checked,
      afterCheck: afterCheck.rows[0].checked,
      unchecked,
      afterUncheck: afterUncheck.rows[0].checked,
    }).toEqual({
      checked: { ok: true, value: { rev: before.rev + 1 } },
      afterCheck: true,
      unchecked: { ok: true, value: { rev: before.rev + 2 } },
      afterUncheck: false,
    });
  });

  it("cocher un article déjà coché garde sa date de cochage", async () => {
    const before = await owner.query(
      "select checked_at from shopping_items where id = $1",
      [s.shopping.checkedItemA],
    );

    await setChecked(s.hash, s.shopping.checkedItemA, true);
    const after = await owner.query(
      "select checked_at from shopping_items where id = $1",
      [s.shopping.checkedItemA],
    );

    expect(after.rows[0].checked_at).toEqual(before.rows[0].checked_at);
  });

  it("n'écrit que dans la liste du lien : la liste d'un autre workspace n'est pas touchée", async () => {
    const otherBefore = await listState(s.shopping.listB);

    await addGuest(s.hash, "intrus");
    await setChecked(s.hash, s.shopping.itemA, true);

    expect(await listState(s.shopping.listB)).toEqual(otherBefore);
  });
});

describe("guest.add_item : limites", () => {
  let s: Scenario;
  beforeAll(async () => {
    s = await createScenario();
  });

  it("accepte 80 caractères (emoji compté pour un) et refuse 81, sans rien écrire", async () => {
    const ok = await addGuest(s.hash, "é".repeat(79) + "🍎");
    const before = await listState(s.shopping.listA);

    const tooLong = await addGuest(s.hash, "a".repeat(81));
    const tooLongEmoji = await addGuest(s.hash, "🍎".repeat(81));

    expect({
      ok: ok.ok,
      tooLong,
      tooLongEmoji,
      after: await listState(s.shopping.listA),
    }).toEqual({
      ok: true,
      tooLong: { ok: false, error: "GL002:libellé trop long" },
      tooLongEmoji: { ok: false, error: "GL002:libellé trop long" },
      after: before,
    });
  });

  it("refuse un libellé vide, blanc ou NULL, un rayon inconnu ou NULL (GL005, sans valeur dans le message)", async () => {
    const before = await listState(s.shopping.listA);

    const results = await Promise.all([
      addGuest(s.hash, ""),
      addGuest(s.hash, "   "),
      addGuest(s.hash, null),
      addGuest(s.hash, "ok", "pas-un-rayon-secret-42"),
      addGuest(s.hash, "ok", null as unknown as string),
    ]);

    expect(results).toEqual(
      results.map(() => ({ ok: false, error: "GL005:paramètre invalide" })),
    );
    expect(await listState(s.shopping.listA)).toEqual(before);
  });

  it("applique la règle de cleanLabel : NBSP et U+FEFF sont des espaces, U+00AD est retiré, U+200D entre emoji est gardé", async () => {
    const results = await Promise.all([
      addGuest(s.hash, "a\u00a0\u00a0b\ufeffc"),
      addGuest(s.hash, "ca\u00adfé"),
      addGuest(s.hash, "👨\u200d👩"),
    ]);

    expect(
      results.map((r) =>
        r.ok ? (r.value as { label: string }).label : r.error,
      ),
    ).toEqual(["a b c", "café", "👨\u200d👩"]);
  });

  it("refuse (GL005) un caractère de contrôle ou un invisible de format, ou un libellé fait de U+200D seul, sans rien écrire", async () => {
    const before = await listState(s.shopping.listA);

    const results = await Promise.all(
      [
        "a\u0007b",
        "a\u007fb",
        "a\u0085b",
        "a\u200bb",
        "a\u200eb",
        "a\u202eb",
        "a\u2066b",
        "a\u2060b",
        "a\u0600b",
        "a\u06ddb",
        "a\u070fb",
        "a\u0890b",
        "a\u0891b",
        "a\u08e2b",
        "a\u{110bd}b",
        "a\u{110cd}b",
        "a\u{13430}b",
        "a\u{1343f}b",
        "a\u{1bca0}b",
        "a\u{1d173}b",
        "a\u{e0001}b",
        "a\u{e0041}b",
        "a\u{e007f}b",
        "\u200d",
      ].map((label) => addGuest(s.hash, label)),
    );

    expect(results).toEqual(
      results.map(() => ({ ok: false, error: "GL005:paramètre invalide" })),
    );
    expect(await listState(s.shopping.listA)).toEqual(before);
  });

  it("refuse le 301ᵉ article, accepte le 300ᵉ", async () => {
    const current = (await listState(s.shopping.listA)).items;
    await fillList(s, 298 - current);

    const at299 = await addGuest(s.hash, "299e");
    const at300 = await addGuest(s.hash, "300e");
    const at301 = await addGuest(s.hash, "301e");

    expect({
      at299: at299.ok,
      at300: at300.ok,
      at301,
      count: (await listState(s.shopping.listA)).items,
    }).toEqual({
      at299: true,
      at300: true,
      at301: { ok: false, error: "GL003:liste pleine" },
      count: 300,
    });
  });
});

describe("guest.add_item : débit", () => {
  let s: Scenario;
  beforeAll(async () => {
    s = await createScenario();
  });

  it("refuse le 31ᵉ ajout en 60 s ; les ajouts anciens et ceux du propriétaire ne comptent pas", async () => {
    await fillList(s, 20, { guest: true, ageMinutes: 5 });
    await fillList(s, 20, { guest: false });
    await fillList(s, 29, { guest: true });

    const thirtieth = await addGuest(s.hash, "trentième");
    const thirtyFirst = await addGuest(s.hash, "trente et unième");

    expect({
      thirtieth: thirtieth.ok,
      thirtyFirst,
    }).toEqual({
      thirtieth: true,
      thirtyFirst: { ok: false, error: "GL004:trop d'ajouts" },
    });
  });

  it("un refus de débit n'écrit rien et ne touche pas rev ; set_checked n'est pas limité", async () => {
    const before = await listState(s.shopping.listA);

    const refused = await addGuest(s.hash, "encore");
    const checked = await setChecked(s.hash, s.shopping.itemA, true);

    expect(refused.ok).toBe(false);
    expect(checked.ok).toBe(true);
    expect(await listState(s.shopping.listA)).toEqual({
      ...before,
      rev: before.rev + 1,
    });
  });

  it("le débit d'une autre liste est indépendant", async () => {
    const other = await addGuest(s.hashB, "autre liste");

    expect(other.ok).toBe(true);
  });
});

describe("guest.set_checked : appartenance", () => {
  let s: Scenario;
  beforeAll(async () => {
    s = await createScenario();
  });

  it("refuse un item_id d'une autre liste (GL006) sans rien modifier", async () => {
    const before = await listState(s.shopping.listA);
    const otherItem = await owner.query(
      "select checked_at is not null as checked from shopping_items where id = $1",
      [s.shopping.itemB],
    );

    const crossed = await setChecked(s.hash, s.shopping.itemB, true);
    const unknown = await setChecked(
      s.hash,
      "00000000-0000-4000-8000-000000000000",
      true,
    );
    const nullId = await setChecked(s.hash, null, true);
    const nullFlag = await setChecked(s.hash, s.shopping.itemA, null);
    const afterOther = await owner.query(
      "select checked_at is not null as checked from shopping_items where id = $1",
      [s.shopping.itemB],
    );

    expect({
      crossed,
      unknown,
      nullId,
      nullFlag,
      otherChanged: afterOther.rows[0].checked !== otherItem.rows[0].checked,
      state: await listState(s.shopping.listA),
    }).toEqual({
      crossed: { ok: false, error: "GL006:article introuvable" },
      unknown: { ok: false, error: "GL006:article introuvable" },
      nullId: { ok: false, error: "GL006:article introuvable" },
      nullFlag: { ok: false, error: "GL005:paramètre invalide" },
      otherChanged: false,
      state: before,
    });
  });
});

describe("jeton invalide ou révoqué", () => {
  let s: Scenario;
  beforeAll(async () => {
    s = await createScenario();
  });

  it("répond par la même erreur GL001 pour un jeton inconnu, révoqué, mal formé ou NULL, sur les deux fonctions", async () => {
    const before = await listState(s.shopping.listA);

    const errors = await Promise.all([
      addGuest(hashToken(newToken()), "x"),
      addGuest(s.revokedHash, "x"),
      addGuest("pas-un-hachage", "x"),
      addGuest(null, "x"),
      setChecked(hashToken(newToken()), s.shopping.itemA, true),
      setChecked(s.revokedHash, s.shopping.itemA, true),
      setChecked("pas-un-hachage", s.shopping.itemA, true),
      setChecked(null, s.shopping.itemA, true),
    ]);

    expect(new Set(errors.map((e) => JSON.stringify(e))).size).toBe(1);
    expect(errors[0]).toEqual({ ok: false, error: "GL001:lien invalide" });
    expect(await listState(s.shopping.listA)).toEqual(before);
  });

  it("un jeton révoqué n'écrit plus : le lien écrit, puis plus rien après la révocation", async () => {
    const before = await addGuest(s.hash, "avant");

    await owner.query(
      "update shopping_share_links set revoked_at = now() where id = $1",
      [s.links.linkA],
    );
    const added = await addGuest(s.hash, "après");
    const checked = await setChecked(s.hash, s.shopping.itemA, true);

    expect({ before: before.ok, added, checked }).toEqual({
      before: true,
      added: { ok: false, error: "GL001:lien invalide" },
      checked: { ok: false, error: "GL001:lien invalide" },
    });
  });

  it("une révocation validée pendant l'attente du verrou empêche l'écriture : GL001 sur les deux fonctions, rien d'écrit", async () => {
    const lockedScenario = await createScenario();
    const before = await listState(lockedScenario.shopping.listA);

    const results = await whileListLocked(
      lockedScenario.shopping.listA,
      [
        () => addGuest(lockedScenario.hash, "pendant le verrou"),
        () =>
          setChecked(lockedScenario.hash, lockedScenario.shopping.itemA, true),
      ],
      async () => {
        await owner.query(
          "update shopping_share_links set revoked_at = now() where id = $1",
          [lockedScenario.links.linkA],
        );
      },
    );
    const item = await owner.query(
      "select checked_at is not null as checked from shopping_items where id = $1",
      [lockedScenario.shopping.itemA],
    );

    expect({
      results,
      checked: item.rows[0].checked,
      state: await listState(lockedScenario.shopping.listA),
    }).toEqual({
      results: [
        { ok: false, error: "GL001:lien invalide" },
        { ok: false, error: "GL001:lien invalide" },
      ],
      checked: false,
      state: before,
    });
  });
});

describe("droits d'app_guest", () => {
  it("n'a EXECUTE que sur read_list, read_overrides, add_item et set_checked, tous schémas confondus", async () => {
    const functions = await owner.query(
      `select n.nspname || '.' || p.proname as name from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('pg_catalog', 'information_schema') and has_function_privilege('app_guest', p.oid, 'EXECUTE')
          and has_schema_privilege('app_guest', n.oid, 'USAGE')
        order by 1`,
    );

    expect(functions.rows.map((row) => row.name)).toEqual([
      "guest.add_item",
      "guest.read_list",
      "guest.read_overrides",
      "guest.set_checked",
    ]);
  });

  it("n'accorde aucun droit de suppression, de renommage ni de vidage : tout DELETE, UPDATE et INSERT direct est refusé", async () => {
    const attempts = [
      "delete from public.shopping_items",
      "update public.shopping_items set label = 'x'",
      "insert into public.shopping_items default values",
      "delete from public.shopping_lists",
      "update public.shopping_lists set rev = rev + 1",
    ];

    const outcomes = await Promise.all(
      attempts.map((sqlText) => outcome(tagged(guest.query(sqlText)))),
    );

    expect(outcomes).toEqual(attempts.map(() => GRANT_REFUSAL));
  });

  it("les fonctions d'écriture sont SECURITY DEFINER, à search_path = pg_catalog, pg_temp, et ne lisent pas token_ciphertext", async () => {
    const functions = await owner.query(
      `select n.nspname || '.' || p.proname as name, p.prosecdef,
              p.prosrc ~* 'token_ciphertext' as reads_cipher,
              coalesce(p.proconfig, '{}') as config
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'guest' and p.proname in ('add_item', 'set_checked')
        order by 1`,
    );

    expect(
      functions.rows.map((row) => ({
        name: row.name,
        definer: row.prosecdef,
        readsCipher: row.reads_cipher,
        searchPath: (row.config as string[]).includes(
          "search_path=pg_catalog, pg_temp",
        ),
      })),
    ).toEqual(
      ["guest.add_item", "guest.set_checked"].map((name) => ({
        name,
        definer: true,
        readsCipher: false,
        searchPath: true,
      })),
    );
  });
});

describe("durcissement des fonctions invitées", () => {
  it("toute fonction atteignable depuis une DEFINER invité a search_path = pg_catalog, pg_temp", async () => {
    const names = [
      "guest.add_item",
      "guest.set_checked",
      "app.guest_link",
      "app.shopping_list_lock_key",
      "app.rotate_shopping_channel",
      "app.guard_share_link_revocation",
    ];
    const result = await owner.query(
      `select n.nspname || '.' || p.proname as name, coalesce(p.proconfig, '{}') as config
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname || '.' || p.proname = any($1::text[])`,
      [names],
    );

    const byName = new Map(
      result.rows.map((row) => [row.name as string, row.config as string[]]),
    );
    expect(
      names.map((name) => [
        name,
        byName.get(name)?.includes("search_path=pg_catalog, pg_temp") ?? false,
      ]),
    ).toEqual(names.map((name) => [name, true]));
  });

  it("add_item et set_checked portent lock_timeout = 2s dans leur définition", async () => {
    const result = await owner.query(
      `select p.proname, coalesce(p.proconfig, '{}') as config
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'guest' and p.proname in ('add_item', 'set_checked')
        order by 1`,
    );

    expect(
      result.rows.map((row) => [
        row.proname,
        (row.config as string[]).includes("lock_timeout=2s"),
      ]),
    ).toEqual([
      ["add_item", true],
      ["set_checked", true],
    ]);
  });

  it("les deux fonctions de déclencheur atteignables restent sans nom de type ni de relation (rien à détourner via pg_temp)", async () => {
    const result = await owner.query(
      `select p.proname, p.prosrc
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname in ('set_updated_at', 'guard_shopping_rev')
        order by 1`,
    );

    expect(result.rows.map((row) => row.proname)).toEqual([
      "guard_shopping_rev",
      "set_updated_at",
    ]);
    for (const row of result.rows) {
      const source = String(row.prosrc);
      expect({ name: row.proname, cast: source.includes("::") }).toEqual({
        name: row.proname,
        cast: false,
      });
      expect({
        name: row.proname,
        relation:
          /\b(join|into|update|table|cast)\b|(?<!distinct )\bfrom\b/i.test(
            source,
          ),
      }).toEqual({ name: row.proname, relation: false });
    }
  });

  it("échoue en 55P03 en moins de 3 s quand le verrou de la liste est tenu par ailleurs", async () => {
    const s = await createScenario();
    const holder = await owner.connect();
    let outcome: string;
    let elapsed = 0;
    try {
      await holder.query(
        "select pg_advisory_lock(app.shopping_list_lock_key($1))",
        [s.shopping.listA],
      );
      const started = Date.now();
      try {
        await guest.query("select guest.add_item($1, 'lait', 'other')", [
          s.hash,
        ]);
        outcome = "aucune erreur";
      } catch (error) {
        outcome = errorTag(error);
      }
      elapsed = Date.now() - started;
    } finally {
      await holder
        .query("select pg_advisory_unlock(app.shopping_list_lock_key($1))", [
          s.shopping.listA,
        ])
        .catch(() => undefined);
      holder.release();
    }

    expect(outcome).toBe("55P03");
    expect(elapsed).toBeLessThan(3_000);
  });

  it("refuse (GL007, message fixe) un niveau d'isolement autre que READ COMMITTED, sur les deux fonctions", async () => {
    const s = await createScenario();
    const client = await guest.connect();
    const errors: string[] = [];
    try {
      for (const statement of [
        "select guest.add_item($1, 'lait', 'other')",
        "select guest.set_checked($1, gen_random_uuid(), true)",
      ]) {
        for (const level of ["repeatable read", "serializable"]) {
          await client.query(`begin isolation level ${level}`);
          try {
            await client.query(statement, [s.hash]);
            errors.push("aucune erreur");
          } catch (error) {
            errors.push(
              `${errorTag(error)}:${String((error as { message?: unknown }).message)}`,
            );
          } finally {
            await client.query("rollback");
          }
        }
      }
    } finally {
      client.release();
    }

    expect(errors).toEqual(Array(4).fill("GL007:niveau d'isolement non admis"));
  });
});

describe("exploitation de pg_temp par app_guest", () => {
  let s: Scenario;
  beforeAll(async () => {
    s = await createScenario();
  });

  it("n'exécute pas un type ou une fonction piégés créés dans pg_temp quand l'invité écrit", async () => {
    const client = await guest.connect();
    let added: unknown = null;
    let checked: unknown = null;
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
          await client.query(
            "create domain pg_temp.text as pg_catalog.text check (pg_temp.trap(null))",
          );
        })(),
      );
      for (const [name, run] of [
        [
          "added",
          () =>
            client.query(
              "select guest.add_item($1, 'pg_temp', 'other') as result",
              [s.hash],
            ),
        ],
        [
          "checked",
          () =>
            client.query("select guest.set_checked($1, $2, true) as result", [
              s.hash,
              s.shopping.itemA,
            ]),
        ],
      ] as const) {
        let outcomeTag: string;
        try {
          await run();
          outcomeTag = "aucune erreur";
        } catch (error) {
          outcomeTag = errorTag(error);
        }
        if (name === "added") added = outcomeTag;
        else checked = outcomeTag;
      }
    } finally {
      await client
        .query("drop domain if exists pg_temp.uuid")
        .catch(() => undefined);
      await client
        .query("drop domain if exists pg_temp.text")
        .catch(() => undefined);
      await client
        .query("drop function if exists pg_temp.trap(pg_catalog.uuid)")
        .catch(() => undefined);
      client.release();
    }

    expect({ added, checked }).toEqual({
      added: "aucune erreur",
      checked: "aucune erreur",
    });
  });
});

describe("concurrence entre l'app et l'invité à 299 articles", () => {
  it("n'atteint jamais plus de 300 articles : l'un des deux ajouts est refusé", async () => {
    const s = await createScenario();
    const current = (await listState(s.shopping.listA)).items;
    await fillList(s, 299 - current);

    // Verrou tenu par le propriétaire : les deux ajouts attendent, puis passent l'un après l'autre.
    const results = await whileListLocked(s.shopping.listA, [
      () =>
        db
          .asUser(s.core.userA, (tx) =>
            addItem(s.core.workspaceA, "côté app", tx),
          )
          .then(
            () => "ok",
            (error: unknown) => (error as { code?: string }).code ?? "autre",
          ),
      () =>
        addGuest(s.hash, "côté invité").then((r) => (r.ok ? "ok" : r.error)),
    ]);

    const state = await listState(s.shopping.listA);
    expect(state.items).toBe(300);
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(
      results.find((r) => r !== "ok") === "list_full" ||
        results.find((r) => r !== "ok") === "GL003:liste pleine",
    ).toBe(true);
  });

  it("répété : jamais plus de 300 articles, rev avancé d'autant d'ajouts réussis", async () => {
    const s = await createScenario();
    const startRev = (await listState(s.shopping.listA)).rev;
    const current = (await listState(s.shopping.listA)).items;
    await fillList(s, 294 - current);

    const outcomes = await Promise.all([
      ...Array.from({ length: 5 }, (_, i) =>
        db
          .asUser(s.core.userA, (tx) =>
            addItem(s.core.workspaceA, `app ${i}`, tx),
          )
          .then(
            () => true,
            () => false,
          ),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        addGuest(s.hash, `invité ${i}`).then((r) => r.ok),
      ),
    ]);

    const state = await listState(s.shopping.listA);
    expect(state.items).toBe(300);
    expect(outcomes.filter(Boolean)).toHaveLength(6);
    expect(state.rev).toBe(startRev + 6);
  });
});
