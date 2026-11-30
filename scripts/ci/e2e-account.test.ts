// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { buildEmail, findUserId, run, signUp } from "./e2e-account.mjs";

// Valeurs fictives : aucun hôte ni mot de passe réel.
const OWNER_URL =
  "postgresql://neondb_owner:npg_owner@ep-fake-9.eu-central-1.aws.neon.example/neondb?sslmode=require";
const BASE_URL = "https://auth.fake.neon.example/neondb/auth";
const PASSWORD =
  "ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12";
const USER_ID = "3f2c9d1e-1b7a-4c55-9a53-0c1d2e3f4a5b";
const SECRETS = [PASSWORD, "npg_owner", "ep-fake-9"];

const asError = (e: unknown): Error => e as Error;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

function setup(overrides: { signUpStatus?: number; rows?: unknown[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "e2e-account-"));
  const githubEnv = join(dir, "env");
  const out: string[] = [];
  let tick = 0;
  const maskTicks: number[] = [];
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    if (String(url).endsWith("/sign-up/email")) {
      return jsonResponse(
        { token: "secret-token", user: { id: "x" } },
        overrides.signUpStatus ?? 200,
      );
    }
    return jsonResponse({ rows: overrides.rows ?? [{ id: USER_ID }] });
  });
  const io = {
    fetch: fetchMock as unknown as typeof fetch,
    log: (line: string) => {
      out.push(line);
      tick += 1;
      if (line.startsWith("::add-mask::")) maskTicks.push(tick);
    },
    randomPassword: () => PASSWORD,
  };
  const env = {
    GITHUB_ACTIONS: "true",
    GITHUB_ENV: githubEnv,
    GITHUB_RUN_ID: "424242",
    OWNER: OWNER_URL,
    NEON_AUTH_BASE_URL: BASE_URL,
  };
  return { githubEnv, out, io, env, calls, maskTicks, fetchMock };
}

const ARGS = ["--owner-env", "OWNER"];

describe("buildEmail", () => {
  it("compose une adresse e2e du run", () => {
    expect(buildEmail("424242", "example.test", "2")).toBe(
      "e2e-424242-2@example.test",
    );
  });
  it("prend la tentative 1 par défaut", () => {
    expect(buildEmail("424242", "example.test")).toBe(
      "e2e-424242-1@example.test",
    );
  });
  it("ajoute la part de la matrice e2e : un courriel distinct par part", () => {
    expect(buildEmail("424242", "example.test", "1", "3")).toBe(
      "e2e-424242-1-p3@example.test",
    );
    expect(() => buildEmail("42", "example.test", "1", "3;x")).toThrow();
    expect(() => buildEmail("42", "example.test", "1", "")).toThrow();
  });
  it("refuse un identifiant de run ou un domaine aux caractères inattendus", () => {
    expect(() => buildEmail("42;rm", "example.test")).toThrow();
    expect(() => buildEmail("42", "exa mple.test")).toThrow();
    expect(() => buildEmail("42", "example.test", "1;x")).toThrow();
  });
});

describe("signUp", () => {
  it("poste e-mail, mot de passe et nom sur /sign-up/email, avec l'Origin demandée", async () => {
    const { io, calls } = setup();
    await signUp(
      {
        baseUrl: BASE_URL + "/",
        email: "e2e-1@example.test",
        password: PASSWORD,
        origin: "https://app.fake.example",
      },
      io.fetch,
    );
    expect(calls[0].url).toBe(`${BASE_URL}/sign-up/email`);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      email: "e2e-1@example.test",
      password: PASSWORD,
      name: "E2E",
    });
    expect((calls[0].init.headers as Record<string, string>).Origin).toBe(
      "https://app.fake.example",
    );
  });

  it("n'envoie pas d'Origin par défaut", async () => {
    const { io, calls } = setup();
    await signUp(
      { baseUrl: BASE_URL, email: "e2e-1@example.test", password: PASSWORD },
      io.fetch,
    );
    expect(
      (calls[0].init.headers as Record<string, string>).Origin,
    ).toBeUndefined();
  });

  it("échoue lisiblement, sans corps ni secret, sur un statut d'erreur", async () => {
    const failing = vi.fn(
      async () =>
        new Response(`{"message":"boom ${PASSWORD} ep-fake-9"}`, {
          status: 403,
        }),
    ) as unknown as typeof fetch;
    const error = (await signUp(
      { baseUrl: BASE_URL, email: "e2e-1@example.test", password: PASSWORD },
      failing,
    ).catch(asError)) as Error;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain("403");
    for (const secret of [...SECRETS, "boom", "auth.fake"])
      expect(error.message).not.toContain(secret);
  });

  it("cite le code d'erreur Better Auth, jamais le reste du corps", async () => {
    const failing = vi.fn(
      async () =>
        new Response(
          `{"code":"INVALID_EMAIL","message":"boom ${PASSWORD} ep-fake-9"}`,
          { status: 400 },
        ),
    ) as unknown as typeof fetch;
    const error = (await signUp(
      { baseUrl: BASE_URL, email: "e2e-1@example.test", password: PASSWORD },
      failing,
    ).catch(asError)) as Error;

    expect(error.message).toContain("400");
    expect(error.message).toContain("INVALID_EMAIL");
    for (const secret of [...SECRETS, "boom"])
      expect(error.message).not.toContain(secret);
  });

  it("ignore un code qui n'a pas la forme d'un jeton MAJUSCULE_SOUS_TIRET", async () => {
    const failing = vi.fn(
      async () =>
        new Response(`{"code":"mot de passe ${PASSWORD}"}`, { status: 400 }),
    ) as unknown as typeof fetch;
    const error = (await signUp(
      { baseUrl: BASE_URL, email: "e2e-1@example.test", password: PASSWORD },
      failing,
    ).catch(asError)) as Error;

    expect(error.message).not.toContain("code ");
    expect(error.message).not.toContain(PASSWORD);
  });

  it("échoue sans citer l'erreur réseau d'origine", async () => {
    const failing = vi.fn(async () => {
      throw new Error(`connect ECONNREFUSED ${BASE_URL} ${PASSWORD}`);
    }) as unknown as typeof fetch;
    const error = (await signUp(
      { baseUrl: BASE_URL, email: "e2e-1@example.test", password: PASSWORD },
      failing,
    ).catch(asError)) as Error;
    expect(error.message).not.toContain(PASSWORD);
    expect(error.message).not.toContain("auth.fake");
  });
});

describe("findUserId", () => {
  it("lit l'id par SQL paramétré sur HTTP avec l'URL propriétaire", async () => {
    const { io, calls } = setup();
    await expect(
      findUserId(OWNER_URL, "e2e-1@example.test", io.fetch),
    ).resolves.toBe(USER_ID);
    expect(calls[0].url).toBe(
      "https://ep-fake-9.eu-central-1.aws.neon.example/sql",
    );
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.query).toContain('neon_auth."user"');
    expect(body.query).not.toContain("e2e-1@example.test");
    expect(body.params).toEqual(["e2e-1@example.test"]);
    expect(
      (calls[0].init.headers as Record<string, string>)[
        "Neon-Connection-String"
      ],
    ).toBe(OWNER_URL);
  });

  it("échoue si aucun utilisateur n'est trouvé ou si l'id n'est pas un uuid", async () => {
    const empty = setup({ rows: [] });
    await expect(
      findUserId(OWNER_URL, "e2e-1@example.test", empty.io.fetch),
    ).rejects.toThrow(/introuvable/);
    const bad = setup({ rows: [{ id: "pas-un-uuid" }] });
    await expect(
      findUserId(OWNER_URL, "e2e-1@example.test", bad.io.fetch),
    ).rejects.toThrow(/introuvable|refusé/);
  });

  it("échoue sans corps ni URL sur un statut d'erreur", async () => {
    const failing = vi.fn(
      async () => new Response(`ep-fake-9 npg_owner`, { status: 500 }),
    ) as unknown as typeof fetch;
    const error = (await findUserId(OWNER_URL, "a@b.test", failing).catch(
      asError,
    )) as Error;
    expect(error.message).toContain("500");
    for (const secret of SECRETS) expect(error.message).not.toContain(secret);
  });
});

describe("run", () => {
  it("masque mot de passe et e-mail avant d'écrire dans $GITHUB_ENV, puis écrit les trois variables", async () => {
    const { githubEnv, out, io, env, maskTicks } = setup();
    const original = io.log;
    // La première ligne de journal après l'écriture marque l'ordre : on lit le fichier à chaque log.
    const seenEnvAtLog: string[] = [];
    io.log = (line: string) => {
      seenEnvAtLog.push(
        existsSync(githubEnv) ? readFileSync(githubEnv, "utf8") : "",
      );
      original(line);
    };
    await run(ARGS, env, io);
    const written = readFileSync(githubEnv, "utf8");
    expect(written).toBe(
      `E2E_USER_EMAIL=e2e-424242-1@example.test\nE2E_USER_PASSWORD=${PASSWORD}\nSEED_OWNER_USER_ID=${USER_ID}\n`,
    );
    const maskLines = out.filter((l) => l.startsWith("::add-mask::"));
    expect(maskLines).toContain(`::add-mask::${PASSWORD}`);
    expect(maskLines).toContain("::add-mask::e2e-424242-1@example.test");
    // Tous les masques sont passés avant la première écriture du fichier.
    const firstWriteLog = seenEnvAtLog.findIndex((s) => s !== "");
    const lastMask = out
      .map((l) => l.startsWith("::add-mask::"))
      .lastIndexOf(true);
    expect(firstWriteLog === -1 || firstWriteLog > lastMask).toBe(true);
    expect(maskTicks.length).toBeGreaterThanOrEqual(2);
  });

  it("n'affiche ni mot de passe ni URL hors des lignes de masque", async () => {
    const { out, io, env } = setup();
    await run(ARGS, env, io);
    const visible = out.filter((l) => !l.startsWith("::add-mask::")).join("\n");
    for (const secret of [...SECRETS, BASE_URL, "auth.fake"])
      expect(visible).not.toContain(secret);
  });

  it("hors GitHub Actions : refuse de tourner, rien d'écrit ni de masqué", async () => {
    const { githubEnv, out, io, env, fetchMock } = setup();
    await expect(
      run(ARGS, { ...env, GITHUB_ACTIONS: undefined }, io),
    ).rejects.toThrow(/GitHub Actions/);
    expect(existsSync(githubEnv)).toBe(false);
    expect(out).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("exige l'URL d'auth, l'URL propriétaire et --owner-env", async () => {
    const a = setup();
    await expect(run([], a.env, a.io)).rejects.toThrow(/--owner-env/);
    const b = setup();
    await expect(
      run(ARGS, { ...b.env, NEON_AUTH_BASE_URL: undefined }, b.io),
    ).rejects.toThrow(/NEON_AUTH_BASE_URL manquante/);
    const c = setup();
    await expect(
      run(ARGS, { ...c.env, OWNER: undefined }, c.io),
    ).rejects.toThrow(/OWNER manquante/);
  });

  it("n'écrit rien si l'inscription échoue", async () => {
    const { githubEnv, io, env } = setup({ signUpStatus: 422 });
    await expect(run(ARGS, env, io)).rejects.toThrow(/422/);
    expect(existsSync(githubEnv)).toBe(false);
  });

  it("varie l'e-mail à la relance du job (GITHUB_RUN_ATTEMPT)", async () => {
    const { io, env, githubEnv } = setup();
    await run(ARGS, { ...env, GITHUB_RUN_ATTEMPT: "2" }, io);

    expect(readFileSync(githubEnv, "utf8")).toContain(
      "E2E_USER_EMAIL=e2e-424242-2@example.test\n",
    );
  });

  it("--part : courriel distinct par part de la matrice, masqué comme les autres", async () => {
    const { out, io, env, githubEnv } = setup();
    await run([...ARGS, "--part", "3"], env, io);

    expect(readFileSync(githubEnv, "utf8")).toContain(
      "E2E_USER_EMAIL=e2e-424242-1-p3@example.test\n",
    );
    expect(out).toContain("::add-mask::e2e-424242-1-p3@example.test");
    await expect(
      run([...ARGS, "--part", "3;id"], env, setup().io),
    ).rejects.toThrow(/--part/);
  });

  it("masque l'id de l'utilisateur avant la fin", async () => {
    const { out, io, env } = setup();
    await run(ARGS, env, io);

    expect(out).toContain(`::add-mask::${USER_ID}`);
  });

  it("refuse une option dont la valeur commence par --", async () => {
    const { io, env, githubEnv } = setup();

    await expect(
      run(["--owner-env", "--origin", "x"], env, io),
    ).rejects.toThrow(/--owner-env/);
    await expect(
      run([...ARGS, "--origin", "--email-domain"], env, io),
    ).rejects.toThrow(/--origin/);
    expect(existsSync(githubEnv)).toBe(false);
  });

  it("transmet --origin à l'inscription", async () => {
    const { io, env, calls } = setup();
    await run([...ARGS, "--origin", "http://localhost:3000"], env, io);
    expect((calls[0].init.headers as Record<string, string>).Origin).toBe(
      "http://localhost:3000",
    );
  });
});
