// @vitest-environment node
import { createHash, randomBytes } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createTestUserDb } from "../../../tests/factories/as-user";
import {
  createOwnerPool,
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../../../tests/factories/core";
import { errorTag } from "../../../tests/factories/error-tag";
import { deleteShareLinkFixture } from "../../../tests/factories/share-links";
import {
  deleteShoppingFixture,
  insertShoppingFixture,
  newShoppingFixture,
} from "../../../tests/factories/shopping";

import { getShareStatus, revealShareLink } from "./queries";
import { resetShareKeyReports } from "./share-key-report";
import { createShareLink, regenerateShareLink, revokeShareLink } from "./share";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ captureException }));

// Liens de partage contre la branche Neon test (rôle app_backend réel). Exige la migration 0012 :
// vert sur la base éphémère de la CI seulement tant que la PR n'est pas fusionnée.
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
const s = newShoppingFixture();

const sha256 = (t: string) => createHash("sha256").update(t).digest("hex");
const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => errorTag(e),
  );

type LinkRow = {
  id: string;
  list_id: string;
  token_hash: string;
  token_ciphertext: string | null;
  revoked_at: string | null;
};
async function links(workspace: string): Promise<LinkRow[]> {
  const { rows } = await owner.query<LinkRow>(
    `select id, list_id, token_hash, token_ciphertext, revoked_at::text from shopping_share_links
     where workspace_id = $1 order by created_at, id`,
    [workspace],
  );
  return rows;
}
async function channelOf(list: string): Promise<string> {
  const { rows } = await owner.query<{ channel_id: string }>(
    "select channel_id from shopping_lists where id = $1",
    [list],
  );
  return rows[0]!.channel_id;
}

async function revOf(list: string): Promise<number> {
  const { rows } = await owner.query<{ rev: number }>(
    "select rev from shopping_lists where id = $1",
    [list],
  );
  return Number(rows[0]!.rev);
}

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  await insertShoppingFixture(owner, f, s);
});
beforeEach(async () => {
  await deleteShareLinkFixture(owner, f);
  vi.stubEnv("SHARE_TOKEN_KEY", randomBytes(32).toString("base64"));
  captureException.mockClear();
  resetShareKeyReports();
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  try {
    await deleteShareLinkFixture(owner, f);
    await deleteShoppingFixture(owner, f);
    await deleteCoreFixture(owner, f);
  } finally {
    await Promise.all([owner.end(), db.end()]);
  }
});

describe("createShareLink", () => {
  it("ni token_hash ni token_ciphertext ne contiennent le jeton clair", async () => {
    const r = await db.asUser(f.userA, (tx) =>
      createShareLink(f.workspaceA, tx),
    );
    if (!r.created) throw new Error("création attendue");

    const [row] = await links(f.workspaceA);

    expect(row!.token_hash).toBe(sha256(r.token));
    expect(row!.token_hash).not.toContain(r.token);
    expect(row!.token_ciphertext).toMatch(/^v1\./);
    expect(row!.token_ciphertext).not.toContain(r.token);
    expect(r.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(r.revealable).toBe(true);
  });

  it("le chiffré est lié à l'id du lien : revealShareLink rend le même jeton", async () => {
    const r = await db.asUser(f.userA, (tx) =>
      createShareLink(f.workspaceA, tx),
    );
    if (!r.created) throw new Error("création attendue");

    const shown = await db.asUser(f.userA, (tx) =>
      revealShareLink(f.workspaceA, tx),
    );

    expect(shown).toEqual({ revealable: true, token: r.token });
    expect((await links(f.workspaceA))[0]!.id).toBe(r.linkId);
  });

  it("sans clé, le lien neuf est renvoyé une fois et token_ciphertext reste NULL", async () => {
    vi.stubEnv("SHARE_TOKEN_KEY", "");

    const r = await db.asUser(f.userA, (tx) =>
      createShareLink(f.workspaceA, tx),
    );
    if (!r.created) throw new Error("création attendue");

    expect(r.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(r.revealable).toBe(false);
    expect(r.keyRejected).toBe(false);
    expect((await links(f.workspaceA))[0]!.token_ciphertext).toBeNull();
    expect(
      await db.asUser(f.userA, (tx) => revealShareLink(f.workspaceA, tx)),
    ).toEqual({ revealable: false, keyRejected: false });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("une clé posée mais refusée : lien non réaffichable, signalé par un message fixe", async () => {
    vi.stubEnv("SHARE_TOKEN_KEY", "trop-courte");

    const r = await db.asUser(f.userA, (tx) =>
      createShareLink(f.workspaceA, tx),
    );
    if (!r.created) throw new Error("création attendue");

    expect(r.keyRejected).toBe(true);
    expect(r.revealable).toBe(false);
    expect((await links(f.workspaceA))[0]!.token_ciphertext).toBeNull();
    expect(captureException).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify(captureException.mock.calls[0]![0].message);
    expect(sent).toBe('"SHARE_TOKEN_KEY refusée"');
    expect(sent).not.toContain("trop-courte");
  });

  it("un second createShareLink ne crée pas de doublon et ne renvoie aucun jeton", async () => {
    await db.asUser(f.userA, (tx) => createShareLink(f.workspaceA, tx));

    const second = await db.asUser(f.userA, (tx) =>
      createShareLink(f.workspaceA, tx),
    );

    expect(second.created).toBe(false);
    expect(second).not.toHaveProperty("token");
    expect(await links(f.workspaceA)).toHaveLength(1);
  });
});

describe("regenerateShareLink et revokeShareLink", () => {
  it("régénérer révoque l'ancien, crée le nouveau et change channel_id", async () => {
    const first = await db.asUser(f.userA, (tx) =>
      createShareLink(f.workspaceA, tx),
    );
    if (!first.created) throw new Error("création attendue");
    const channel = await channelOf(s.listA);

    const next = await db.asUser(f.userA, (tx) =>
      regenerateShareLink(f.workspaceA, tx),
    );

    const rows = await links(f.workspaceA);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.id).toBe(first.linkId);
    expect(rows[0]!.revoked_at).not.toBeNull();
    expect(rows[1]!.id).toBe(next.linkId);
    expect(rows[1]!.revoked_at).toBeNull();
    expect(next.token).not.toBe(first.token);
    expect(await channelOf(s.listA)).not.toBe(channel);
  });

  it("l'ancien jeton n'est plus réaffichable, le nouveau l'est", async () => {
    await db.asUser(f.userA, (tx) => createShareLink(f.workspaceA, tx));
    const next = await db.asUser(f.userA, (tx) =>
      regenerateShareLink(f.workspaceA, tx),
    );

    const shown = await db.asUser(f.userA, (tx) =>
      revealShareLink(f.workspaceA, tx),
    );

    expect(shown).toEqual({ revealable: true, token: next.token });
  });

  it("révoquer pose revoked_at, change channel_id et le lien ne se révèle plus", async () => {
    await db.asUser(f.userA, (tx) => createShareLink(f.workspaceA, tx));
    const channel = await channelOf(s.listA);

    await db.asUser(f.userA, (tx) => revokeShareLink(f.workspaceA, tx));

    expect((await links(f.workspaceA))[0]!.revoked_at).not.toBeNull();
    expect(await channelOf(s.listA)).not.toBe(channel);
    expect(
      await db.asUser(f.userA, (tx) => getShareStatus(f.workspaceA, tx)),
    ).toEqual({ active: false, createdAt: null, revealable: false });
    expect(
      await db.asUser(f.userA, (tx) => revealShareLink(f.workspaceA, tx)),
    ).toEqual({ revealable: false, keyRejected: false });
  });

  it("révoquer deux fois, ou sans lien, ne lève rien et garde la date de révocation et le canal", async () => {
    await db.asUser(f.userA, (tx) => createShareLink(f.workspaceA, tx));
    await db.asUser(f.userA, (tx) => revokeShareLink(f.workspaceA, tx));
    const revokedAt = (await links(f.workspaceA))[0]!.revoked_at;
    const channelAfterFirst = await channelOf(s.listA);

    const again = await codeOf(
      db.asUser(f.userA, (tx) => revokeShareLink(f.workspaceA, tx)),
    );

    expect(again).toBe("ok");
    expect((await links(f.workspaceA))[0]!.revoked_at).toBe(revokedAt);
    expect(await channelOf(s.listA)).toBe(channelAfterFirst);
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) => revokeShareLink(f.workspaceA, tx)),
      ),
    ).toBe("ok");
  });

  it("régénérer après une révocation crée un lien actif", async () => {
    await db.asUser(f.userA, (tx) => createShareLink(f.workspaceA, tx));
    await db.asUser(f.userA, (tx) => revokeShareLink(f.workspaceA, tx));

    await db.asUser(f.userA, (tx) => regenerateShareLink(f.workspaceA, tx));

    expect(
      (await db.asUser(f.userA, (tx) => getShareStatus(f.workspaceA, tx)))
        .active,
    ).toBe(true);
  });
});

describe("rev avance avec le partage (le signal temps réel n'est pas ignoré)", () => {
  it("créer, régénérer et révoquer un lien font avancer rev de 1", async () => {
    const r0 = await revOf(s.listA);
    await db.asUser(f.userA, (tx) => createShareLink(f.workspaceA, tx));
    const r1 = await revOf(s.listA);
    await db.asUser(f.userA, (tx) => regenerateShareLink(f.workspaceA, tx));
    const r2 = await revOf(s.listA);
    await db.asUser(f.userA, (tx) => revokeShareLink(f.workspaceA, tx));
    const r3 = await revOf(s.listA);

    expect([r1 - r0, r2 - r1, r3 - r2]).toEqual([1, 1, 1]);
  });

  it("un second createShareLink ou une double révocation ne font pas avancer rev", async () => {
    await db.asUser(f.userA, (tx) => createShareLink(f.workspaceA, tx));
    await db.asUser(f.userA, (tx) => createShareLink(f.workspaceA, tx));
    const afterCreate = await revOf(s.listA);
    await db.asUser(f.userA, (tx) => revokeShareLink(f.workspaceA, tx));
    const afterRevoke = await revOf(s.listA);

    await db.asUser(f.userA, (tx) => revokeShareLink(f.workspaceA, tx));

    expect(afterRevoke).toBe(afterCreate + 1);
    expect(await revOf(s.listA)).toBe(afterRevoke);
  });
});

describe("getShareStatus", () => {
  it("n'expose ni jeton, ni hachage, ni chiffré", async () => {
    const r = await db.asUser(f.userA, (tx) =>
      createShareLink(f.workspaceA, tx),
    );
    if (!r.created) throw new Error("création attendue");

    const status = await db.asUser(f.userA, (tx) =>
      getShareStatus(f.workspaceA, tx),
    );

    expect(Object.keys(status).sort()).toEqual([
      "active",
      "createdAt",
      "revealable",
    ]);
    expect(status.active).toBe(true);
    expect(status.revealable).toBe(true);
    const json = JSON.stringify(status);
    expect(json).not.toContain(r.token);
    expect(json).not.toContain(sha256(r.token));
    expect(json).not.toContain("v1.");
  });

  it("clé changée : le lien reste actif, la révélation échoue et signale keyRejected", async () => {
    await db.asUser(f.userA, (tx) => createShareLink(f.workspaceA, tx));
    vi.stubEnv("SHARE_TOKEN_KEY", randomBytes(32).toString("base64"));

    const shown = await db.asUser(f.userA, (tx) =>
      revealShareLink(f.workspaceA, tx),
    );

    expect(shown).toEqual({ revealable: false, keyRejected: true });
    expect(captureException).toHaveBeenCalledTimes(1);
  });
});

describe("isolation entre workspaces", () => {
  it("userA ne lit ni ne révèle le lien du workspace B", async () => {
    await db.asUser(f.userB, (tx) => createShareLink(f.workspaceB, tx));

    const status = await db.asUser(f.userA, (tx) =>
      getShareStatus(f.workspaceB, tx),
    );
    const shown = await db.asUser(f.userA, (tx) =>
      revealShareLink(f.workspaceB, tx),
    );

    expect(status).toEqual({
      active: false,
      createdAt: null,
      revealable: false,
    });
    expect(shown).toEqual({ revealable: false, keyRejected: false });
  });

  it("userA ne révoque ni ne régénère le lien de B (le lien de B reste actif, son canal intact)", async () => {
    await db.asUser(f.userB, (tx) => createShareLink(f.workspaceB, tx));
    const channel = await channelOf(s.listB);

    await db.asUser(f.userA, (tx) => revokeShareLink(f.workspaceB, tx));
    await codeOf(
      db.asUser(f.userA, (tx) => regenerateShareLink(f.workspaceB, tx)),
    );

    const rows = await links(f.workspaceB);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.revoked_at).toBeNull();
    expect(await channelOf(s.listB)).toBe(channel);
    expect(await links(f.workspaceA)).toHaveLength(0);
  });

  it("userA ne crée pas de lien dans le workspace B", async () => {
    await codeOf(db.asUser(f.userA, (tx) => createShareLink(f.workspaceB, tx)));

    expect(await links(f.workspaceB)).toHaveLength(0);
  });
});
