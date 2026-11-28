// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { withRole } from "./neon-branch.mjs";
import { run, setGuestPassword } from "./guest-password.mjs";

// Valeurs fictives : aucun hôte ni mot de passe réel.
const OWNER_URL =
  "postgresql://neondb_owner:npg_owner@ep-fake-9.eu-central-1.aws.neon.example/neondb?sslmode=require";
const PASSWORD = "ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "guest-password-"));
  const githubEnv = join(dir, "env");
  const out: string[] = [];
  const statements: string[] = [];
  // Repère d'ordre commun au journal et à la requête : un événement par ligne de journal ou par requête.
  let tick = 0;
  const maskTicks: number[] = [];
  const queryTicks: number[] = [];
  const envAtQuery: string[] = [];
  const io = {
    log: (line: string) => {
      out.push(line);
      tick += 1;
      if (line.startsWith("::add-mask::")) maskTicks.push(tick);
    },
    query: vi.fn(async (sql: string) => {
      statements.push(sql);
      tick += 1;
      queryTicks.push(tick);
      envAtQuery.push(
        existsSync(githubEnv) ? readFileSync(githubEnv, "utf8") : "",
      );
    }),
    randomPassword: () => PASSWORD,
  };
  return { githubEnv, out, maskTicks, queryTicks, envAtQuery, statements, io };
}

describe("mot de passe d'app_guest en CI", () => {
  it("pose un mot de passe aléatoire sur app_guest et écrit DATABASE_TEST_GUEST_URL", async () => {
    const { githubEnv, statements, io } = setup();

    await setGuestPassword(
      { ownerUrl: OWNER_URL, envName: "DATABASE_TEST_GUEST_URL", githubEnv },
      io,
    );

    expect(statements).toEqual([
      `ALTER ROLE app_guest WITH PASSWORD '${PASSWORD}'`,
    ]);
    expect(readFileSync(githubEnv, "utf8")).toBe(
      `DATABASE_TEST_GUEST_URL=${withRole(OWNER_URL, "app_guest", PASSWORD)}\n`,
    );
  });

  it("masque le mot de passe et l'URL avant toute requête et toute écriture", async () => {
    const { githubEnv, out, maskTicks, queryTicks, envAtQuery, io } = setup();

    await setGuestPassword(
      { ownerUrl: OWNER_URL, envName: "DATABASE_TEST_GUEST_URL", githubEnv },
      io,
    );

    const masks = out
      .filter((l) => l.startsWith("::add-mask::"))
      .map((l) => l.slice(12));
    expect(masks).toEqual(
      expect.arrayContaining([
        PASSWORD,
        withRole(OWNER_URL, "app_guest", PASSWORD),
      ]),
    );
    expect(maskTicks).toHaveLength(2);
    expect(queryTicks).toHaveLength(1);
    expect(Math.max(...maskTicks)).toBeLessThan(queryTicks[0]);
    expect(envAtQuery).toEqual([""]);
    const plain = out.filter((l) => !l.startsWith("::add-mask::")).join("\n");
    expect(plain).not.toContain(PASSWORD);
    expect(plain).not.toContain("ep-fake-9");
  });

  it("n'écrit rien et n'affiche aucune cause du pilote si la requête échoue", async () => {
    const { githubEnv, out, io } = setup();
    io.query = vi.fn(async () => {
      throw new Error(`connexion refusée ${OWNER_URL}`);
    });

    const failure = await setGuestPassword(
      { ownerUrl: OWNER_URL, envName: "DATABASE_TEST_GUEST_URL", githubEnv },
      io,
    ).then(
      () => undefined,
      (error: Error) => error,
    );

    expect(failure?.message).toContain("app_guest");
    expect(failure?.message).not.toContain("ep-fake-9");
    expect(failure?.message).not.toContain("npg_owner");
    expect(existsSync(githubEnv)).toBe(false);
    const plain = out.filter((l) => !l.startsWith("::add-mask::")).join("\n");
    expect(plain).not.toContain(PASSWORD);
  });

  it("refuse un mot de passe qui ne serait pas hexadécimal (jamais de SQL construit avec autre chose)", async () => {
    const { githubEnv, io, statements } = setup();
    io.randomPassword = () => "x'; DROP ROLE app_backend; --";

    await expect(
      setGuestPassword(
        { ownerUrl: OWNER_URL, envName: "DATABASE_TEST_GUEST_URL", githubEnv },
        io,
      ),
    ).rejects.toThrow();
    expect(statements).toEqual([]);
  });

  it("refuse un nom de variable qui n'est pas un identifiant d'environnement", async () => {
    const { githubEnv, io } = setup();

    await expect(
      setGuestPassword(
        { ownerUrl: OWNER_URL, envName: "X\nPATH", githubEnv },
        io,
      ),
    ).rejects.toThrow();
  });
});

describe("commande guest-password", () => {
  it("refuse de tourner hors GitHub Actions (jamais sur une base de développement)", async () => {
    const { githubEnv, io } = setup();

    await expect(
      run(
        [
          "--owner-env",
          "DATABASE_TEST_URL",
          "--guest-env",
          "DATABASE_TEST_GUEST_URL",
        ],
        { DATABASE_TEST_URL: OWNER_URL, GITHUB_ENV: githubEnv },
        io,
      ),
    ).rejects.toThrow("GitHub Actions");
    expect(io.query).not.toHaveBeenCalled();
  });

  it("lit l'URL propriétaire dans la variable nommée, sans jamais la citer si elle manque", async () => {
    const { githubEnv, io } = setup();

    await expect(
      run(
        [
          "--owner-env",
          "DATABASE_TEST_URL",
          "--guest-env",
          "DATABASE_TEST_GUEST_URL",
        ],
        { GITHUB_ACTIONS: "true", GITHUB_ENV: githubEnv },
        io,
      ),
    ).rejects.toThrow("DATABASE_TEST_URL manquante");
  });

  it("pose le mot de passe quand tout est fourni", async () => {
    const { githubEnv, io, statements } = setup();

    await run(
      [
        "--owner-env",
        "DATABASE_TEST_URL",
        "--guest-env",
        "DATABASE_TEST_GUEST_URL",
      ],
      {
        GITHUB_ACTIONS: "true",
        GITHUB_ENV: githubEnv,
        DATABASE_TEST_URL: OWNER_URL,
      },
      io,
    );

    expect(statements).toHaveLength(1);
    expect(readFileSync(githubEnv, "utf8")).toContain(
      "DATABASE_TEST_GUEST_URL=",
    );
  });
});
