// @vitest-environment node
import { describe, expect, it } from "vitest";

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { collectSecrets } from "./scrub-blob.mjs";
import { extraSecrets, scrubServerLog } from "./scrub-server-log.mjs";

const env = {
  E2E_USER_EMAIL: "e2e-42-1-p1@example.test",
  E2E_USER_PASSWORD: "p4ss-w0rd-s3cret-valeur",
  SEED_OWNER_USER_ID: "11111111-2222-3333-4444-555555555555",
};
const secrets = collectSecrets(env);

describe("scrubServerLog", () => {
  it("masque valeurs d'environnement, URL, hôtes, courriels, jetons et en-têtes Bearer", () => {
    const jwt = "eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJl";
    const raw = [
      `compte ${env.E2E_USER_EMAIL} mot de passe ${env.E2E_USER_PASSWORD}`,
      "postgres://u:pw@ep-cool-name-123.eu-central-1.aws.neon.tech/db?sslmode=require",
      "hôte ep-cool-name-123-pooler.eu-central-1.aws.neon.tech",
      `jeton ${jwt} et Authorization: Bearer abc.def-ghi`,
      "autre personne@exemple.fr",
      "ligne anodine : GET /tasks 200",
    ].join("\n");
    const out = scrubServerLog(raw, secrets);
    for (const bad of [
      env.E2E_USER_EMAIL,
      env.E2E_USER_PASSWORD,
      "pw@ep-",
      "ep-cool",
      jwt,
      "abc.def-ghi",
      "personne@exemple.fr",
    ])
      expect(out).not.toContain(bad);
    expect(out).toContain("ligne anodine : GET /tasks 200");
  });

  it("échoue sans variable obligatoire", () => {
    expect(() => collectSecrets({})).toThrow(/obligatoires absentes/);
  });

  it("masque un mot de passe de pilote Postgres et un mot de passe Neon isolé", () => {
    const out = scrubServerLog(
      "error { password: 'npg_AbC123xyz', host: 'x' } puis npg_Z9y8X7w6V5",
      secrets,
    );
    expect(out).not.toContain("npg_");
    expect(out).toContain("host: 'x'");
  });

  it("n'écrit aucun fichier de sortie quand une variable obligatoire manque", () => {
    const dir = mkdtempSync(join(tmpdir(), "scrub-log-"));
    const input = join(dir, "next.log");
    const output = join(dir, "out.log");
    writeFileSync(input, "ligne");
    let status = 0;
    try {
      execFileSync("node", ["scripts/ci/scrub-server-log.mjs", input, output], {
        env: { PATH: process.env.PATH, NODE_ENV: "test" },
        stdio: "ignore",
      });
    } catch (error) {
      status = (error as { status: number }).status;
    }
    expect(status).toBe(1);
    expect(existsSync(output)).toBe(false);
  });

  it("masque un mot de passe en JSON échappé, y compris celui d'une URL de base (hexadécimal)", () => {
    const guest = "deadbeefcafe0123456789ab";
    const all = [
      ...secrets,
      ...extraSecrets({
        DATABASE_GUEST_URL: `postgresql://app_guest:${guest}@ep-x-123.eu.neon.tech/db`,
      }),
    ];
    const out = scrubServerLog(
      `{\\"password\\":\\"abcd1234efgh\\"} et brut ${guest}`,
      all,
    );
    expect(out).not.toContain("abcd1234efgh");
    expect(out).not.toContain(guest);
  });

  it("masque un hôte Neon après une URL encodée", () => {
    const out = scrubServerLog(
      "cb https%3A%2F%2Fep-cool-name-123.c-2.eu.aws.neon.tech%2Fauth et x%40ep-autre-456.neon.tech",
      secrets,
    );
    expect(out).not.toContain("ep-cool");
    expect(out).not.toContain("ep-autre");
  });

  it("échoue fermé si une valeur sensible reste sous forme base64", () => {
    const b64 = Buffer.from(
      `${env.E2E_USER_EMAIL}:${env.E2E_USER_PASSWORD}`,
    ).toString("base64");
    expect(() =>
      scrubServerLog(`Authorization: Basic ${b64}`, secrets),
    ).toThrow(/base64/);
  });
});
