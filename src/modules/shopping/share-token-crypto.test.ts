// @vitest-environment node
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptToken, encryptToken } from "./share-token-crypto";

const LINK = "3f2b8c1e-aaaa-4bbb-8ccc-0123456789ab";
const OTHER = "9d1e0f77-aaaa-4bbb-8ccc-0123456789ab";
const TOKEN = "tok_Zm9vYmFyLXNlY3JldC10b2tlbi12YWx1ZQ";
const newKey = () => randomBytes(32).toString("base64");

let KEY = "";
beforeEach(() => {
  KEY = newKey();
  vi.stubEnv("SHARE_TOKEN_KEY", KEY);
});
afterEach(() => vi.unstubAllEnvs());

const encrypted = () => {
  const r = encryptToken(TOKEN, LINK);
  if (!r.ok) throw new Error("chiffrement attendu");
  return r.ciphertext;
};
const flip = (ct: string, from: number, to: number) => {
  const raw = Buffer.from(ct.slice(3), "base64url");
  for (let i = from; i < to; i++) {
    const copy = Buffer.from(raw);
    copy[i] ^= 1;
    expect(decryptToken(`v1.${copy.toString("base64url")}`, LINK)).toEqual({
      ok: false,
      reason: "unavailable",
    });
  }
};

describe("encryptToken / decryptToken", () => {
  it("fait l'aller-retour au format v1.<base64url>", () => {
    const ct = encrypted();
    expect(ct).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(Buffer.from(ct.slice(3), "base64url").length).toBe(
      12 + TOKEN.length + 16,
    );
    expect(ct).not.toContain(TOKEN);
    expect(decryptToken(ct, LINK)).toEqual({ ok: true, token: TOKEN });
  });

  it("deux chiffrements du même jeton diffèrent", () => {
    expect(encrypted()).not.toBe(encrypted());
  });

  it("refuse un octet altéré dans l'IV, le chiffré ou le tag, sans texte partiel", () => {
    const ct = encrypted();
    const len = Buffer.from(ct.slice(3), "base64url").length;
    flip(ct, 0, 12);
    flip(ct, 12, len - 16);
    flip(ct, len - 16, len);
  });

  it("refuse un chiffré tronqué ou vide", () => {
    const ct = encrypted();
    expect(decryptToken(ct.slice(0, 20), LINK).ok).toBe(false);
    expect(decryptToken("v1.", LINK).ok).toBe(false);
    expect(decryptToken("", LINK).ok).toBe(false);
  });

  it("refuse le chiffré d'un autre lien (AAD)", () => {
    expect(decryptToken(encrypted(), OTHER)).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });

  it("normalise l'identifiant du lien en minuscules", () => {
    const ct = encrypted();
    expect(decryptToken(ct, LINK.toUpperCase())).toEqual({
      ok: true,
      token: TOKEN,
    });
    const upper = encryptToken(TOKEN, LINK.toUpperCase());
    if (!upper.ok) throw new Error("chiffrement attendu");
    expect(decryptToken(upper.ciphertext, LINK)).toEqual({
      ok: true,
      token: TOKEN,
    });
  });

  it("refuse un préfixe inconnu", () => {
    const ct = encrypted();
    expect(decryptToken(`v2.${ct.slice(3)}`, LINK).ok).toBe(false);
    expect(decryptToken(ct.slice(3), LINK).ok).toBe(false);
  });

  it("clé absente, vide, de mauvaise longueur ou non base64 : indisponible", () => {
    const ct = encrypted();
    for (const bad of [
      undefined,
      "",
      randomBytes(16).toString("base64"),
      randomBytes(33).toString("base64"),
      "pas du base64 !!",
      KEY + "!",
      KEY + "\n",
    ]) {
      vi.stubEnv("SHARE_TOKEN_KEY", bad);
      expect(encryptToken(TOKEN, LINK)).toEqual({
        ok: false,
        reason: "unavailable",
      });
      expect(decryptToken(ct, LINK)).toEqual({
        ok: false,
        reason: "unavailable",
      });
    }
  });

  it("clé erronée : indisponible", () => {
    const ct = encrypted();
    vi.stubEnv("SHARE_TOKEN_KEY", newKey());
    expect(decryptToken(ct, LINK)).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });

  it("lit la clé à l'appel, pas à l'import", () => {
    const ct = encrypted();
    vi.stubEnv("SHARE_TOKEN_KEY", newKey());
    expect(decryptToken(ct, LINK)).toEqual({
      ok: false,
      reason: "unavailable",
    });
    vi.stubEnv("SHARE_TOKEN_KEY", KEY);
    expect(decryptToken(ct, LINK).ok).toBe(true);
  });

  it("ne renvoie jamais la clé, le jeton ou le chiffré dans un résultat d'échec", () => {
    const ct = encrypted();
    const results: { ok: boolean; reason?: string }[] = [
      decryptToken(ct, OTHER),
      decryptToken(`v2.${ct.slice(3)}`, LINK),
      decryptToken(ct.slice(0, 25), LINK),
    ];
    vi.stubEnv("SHARE_TOKEN_KEY", "x");
    results.push(encryptToken(TOKEN, LINK), decryptToken(ct, LINK));
    for (const r of results) {
      expect(r.ok).toBe(false);
      const dump = JSON.stringify(r) + Object.values(r).join(" ");
      for (const secret of [KEY, TOKEN, ct, ct.slice(3)])
        expect(dump).not.toContain(secret);
      expect(Object.keys(r).sort()).toEqual(["ok", "reason"]);
    }
  });
});

describe("identifiant de lien et en-tête", () => {
  it("refuse à la création un linkId qui n'est pas un uuid", () => {
    for (const bad of ["", "pas-un-uuid", `${LINK}x`, "../../etc"]) {
      expect(encryptToken(TOKEN, bad)).toEqual({
        ok: false,
        reason: "unavailable",
      });
    }
  });

  it("refuse au déchiffrement un linkId qui n'est pas un uuid", () => {
    const ct = encrypted();

    expect(decryptToken(ct, "pas-un-uuid")).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });

  it('le fichier commence par import "server-only"', () => {
    const source = readFileSync(
      join(__dirname, "share-token-crypto.ts"),
      "utf8",
    );

    expect(source.startsWith('import "server-only";')).toBe(true);
  });
});

describe("frontière du module", () => {
  const SRC = join(__dirname, "..", "..");
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? files(join(dir, e.name))
        : /\.(ts|tsx)$/.test(e.name)
          ? [join(dir, e.name)]
          : [],
    );
  it("seuls les fichiers de src/modules/shopping/ importent share-token-crypto", () => {
    const importers = files(SRC)
      .map((f) => ({ f, rel: relative(SRC, f).split("\\").join("/") }))
      .filter(({ rel }) => !rel.startsWith("modules/shopping/"))
      .filter(({ f }) => /share-token-crypto/.test(readFileSync(f, "utf8")))
      .map(({ rel }) => rel);
    expect(importers).toEqual([]);
  });
});
