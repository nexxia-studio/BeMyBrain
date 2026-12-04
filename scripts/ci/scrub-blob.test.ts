// @vitest-environment node
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  collectSecrets,
  scrubBlob,
  scrubDirectory,
  scrubText,
} from "./scrub-blob.mjs";

const env = {
  E2E_USER_EMAIL: "e2e-42-1-p1@example.test",
  E2E_USER_PASSWORD: "p4ss-w0rd-s3cret-valeur",
  SEED_OWNER_USER_ID: "11111111-2222-3333-4444-555555555555",
};
const token = "A".repeat(10) + "b_c-d".repeat(6);

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "scrub-test-"));
  dirs.push(d);
  return d;
};

/** Blob fabriqué à la main : report.jsonl + resources/<sha>.md, comme le reporter blob de Playwright. */
function makeBlob(dir: string, files: Record<string, string | Buffer>) {
  const src = tmp();
  for (const [name, content] of Object.entries(files)) {
    const path = join(src, name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, content);
  }
  const zip = join(dir, "report-1-desktop-mobile.zip");
  execFileSync("zip", ["-q", "-r", "-X", zip, "."], { cwd: src });
  return zip;
}
function read(zip: string, name: string) {
  return execFileSync("unzip", ["-p", zip, name]).toString("utf8");
}

describe("scrubText", () => {
  const secrets = collectSecrets(env);
  it("masque les valeurs de l'environnement, brutes et échappées JSON", () => {
    const json = JSON.stringify({ value: env.E2E_USER_PASSWORD, a: 'x"y' });
    const out = scrubText(
      `fill ${env.E2E_USER_EMAIL} ${json} ${env.SEED_OWNER_USER_ID}`,
      secrets,
    );
    expect(out).not.toContain(env.E2E_USER_EMAIL);
    expect(out).not.toContain(env.E2E_USER_PASSWORD);
    expect(out).not.toContain(env.SEED_OWNER_USER_ID);
  });
  it("masque URL postgres, hôte ep-, jeton /l/ et cookies de session", () => {
    const out = scrubText(
      [
        "postgresql://u:pw@ep-cool-name-123456.eu-central-1.aws.neon.tech/db?sslmode=require",
        "host ep-cool-name-123456.eu-central-1.aws.neon.tech",
        `lien /l/${token}`,
        "cookie: __Secure-neon-auth.session_token=abcDEF123; Path=/",
        '{"name":"Cookie","value":"a=b; c=d"}',
        '{"name":"__Secure-neon-auth.session_token","value":"zzz"}',
        '{"authorization":"Bearer abc"}',
      ].join("\n"),
      secrets,
    );
    for (const leak of [
      "postgresql://",
      "ep-cool",
      token,
      "abcDEF123",
      "a=b; c=d",
      "zzz",
      "Bearer abc",
    ])
      expect(out).not.toContain(leak);
    expect(out).toContain("/l/***");
  });
  it("ne touche pas un texte sans valeur sensible, et est idempotent", () => {
    const text = "Se connecter — step-by-step, /dashboard, /l/court";
    expect(scrubText(text, secrets)).toBe(text);
    const once = scrubText(`x ${env.E2E_USER_EMAIL} neon-auth.a=b`, secrets);
    expect(scrubText(once, secrets)).toBe(once);
  });
  it("refuse sans variable obligatoire, sans afficher de valeur", () => {
    expect(() => collectSecrets({ ...env, E2E_USER_PASSWORD: "" })).toThrow(
      /E2E_USER_PASSWORD/,
    );
  });
});

describe("scrubBlob", () => {
  it("nettoie un blob (JSONL et contexte ARIA), qui reste un zip lisible et sans valeur", () => {
    const dir = tmp();
    const jsonl =
      JSON.stringify({
        method: "fill",
        params: { value: env.E2E_USER_PASSWORD },
      }) +
      "\n" +
      JSON.stringify({ title: "ok", duration: 12 }) +
      "\n";
    const zip = makeBlob(dir, {
      "report.jsonl": jsonl,
      "resources/ab12.md": `- textbox: ${env.E2E_USER_EMAIL}\n- /url: /l/${token}\n`,
    });
    expect(scrubDirectory(dir, env)).toBe(1);
    const out = read(zip, "report.jsonl");
    expect(out).not.toContain(env.E2E_USER_PASSWORD);
    const lines = out
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(lines[1]).toEqual({ title: "ok", duration: 12 });
    const md = read(zip, "resources/ab12.md");
    expect(md).not.toContain(env.E2E_USER_EMAIL);
    expect(md).not.toContain(token);
    expect(existsSync(`${zip}.clean`)).toBe(false);
  });
  it("échoue fermé (sans la valeur dans l'erreur) si un fichier binaire contient une valeur", () => {
    const dir = tmp();
    const zip = makeBlob(dir, {
      "resources/x.bin": Buffer.concat([
        Buffer.from([0, 1, 2]),
        Buffer.from(env.E2E_USER_PASSWORD),
      ]),
    });
    let message = "";
    try {
      scrubBlob(zip, collectSecrets(env));
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).toMatch(/binaire/);
    expect(message).not.toContain(env.E2E_USER_PASSWORD);
    expect(existsSync(`${zip}.clean`)).toBe(false);
  });
  it("retire du blob une trace Playwright (zip imbriqué, compressé : le mot de passe n'y est pas lisible)", () => {
    const dir = tmp();
    const inner = tmp();
    writeFileSync(
      join(inner, "trace.network"),
      `fill ${env.E2E_USER_PASSWORD}\n`.repeat(50),
    );
    const traceZip = join(inner, "trace.zip");
    execFileSync("zip", ["-q", "-X", traceZip, "trace.network"], {
      cwd: inner,
    });
    const zip = makeBlob(dir, {
      "resources/trace-abc.zip": readFileSync(traceZip),
      "report.jsonl": "{}\n",
    });
    scrubBlob(zip, collectSecrets(env));
    const names = execFileSync("unzip", ["-Z1", zip]).toString();
    expect(names).not.toContain("trace-abc.zip");
    expect(names).toContain("report.jsonl");
  });
  it("échoue sur un fichier qui n'est pas un zip", () => {
    const dir = tmp();
    const zip = join(dir, "faux.zip");
    writeFileSync(zip, "pas un zip");
    expect(() => scrubBlob(zip, collectSecrets(env))).toThrow(/illisible/);
  });
  it("échoue fermé, sans afficher la valeur, si une valeur reste sous forme base64", () => {
    const dir = tmp();
    const b64 = Buffer.from(`xx${env.E2E_USER_PASSWORD}yy`).toString("base64");
    const zip = makeBlob(dir, { "resources/a.md": `donnée: ${b64}\n` });
    let message = "";
    try {
      scrubBlob(zip, collectSecrets(env));
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).toMatch(/restante/);
    expect(message).not.toContain(env.E2E_USER_PASSWORD);
    expect(message).not.toContain(b64);
    expect(existsSync(`${zip}.clean`)).toBe(false);
  });
  it("refuse un lien symbolique dans le blob", () => {
    const dir = tmp();
    const src = tmp();
    writeFileSync(join(src, "a.md"), "ok");
    symlinkSync("a.md", join(src, "lien.md"));
    const zip = join(dir, "report-2.zip");
    execFileSync("zip", ["-q", "-r", "-y", "-X", zip, "."], { cwd: src });
    expect(() => scrubBlob(zip, collectSecrets(env))).toThrow(/symbolique/);
    expect(existsSync(`${zip}.clean`)).toBe(false);
  });
  it("supprime le fichier .clean résiduel quand la vérification échoue", () => {
    const dir = tmp();
    const b64 = Buffer.from(env.E2E_USER_PASSWORD).toString("base64");
    const zip = makeBlob(dir, { "a.md": b64 });
    expect(() => scrubBlob(zip, collectSecrets(env))).toThrow();
    expect(existsSync(`${zip}.clean`)).toBe(false);
  });
});
