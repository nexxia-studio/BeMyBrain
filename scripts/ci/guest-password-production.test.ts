// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { run } from "./guest-password-production.mjs";
import { withRole } from "./neon-branch.mjs";

const OWNER_URL =
  "postgresql://neondb_owner:npg_owner@ep-fake-9.eu-central-1.aws.neon.example/neondb?sslmode=require";
const PASSWORD = "ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56";
const ENV = {
  GITHUB_ACTIONS: "true",
  DATABASE_URL: OWNER_URL,
  VERCEL_TOKEN: "tok_fake",
  VERCEL_PROJECT_ID: "prj_fake",
  VERCEL_TEAM_ID: "team_fake",
};

function setup(existing: unknown[] = [], sqlStatus = 200) {
  const out: string[] = [];
  const calls: { url: string; method: string; body?: string }[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({
      url,
      method: init.method ?? "GET",
      body: init.body as string | undefined,
    });
    if (url.includes("/sql")) return new Response("{}", { status: sqlStatus });
    if ((init.method ?? "GET") === "GET")
      return Response.json({ envs: existing });
    return Response.json({});
  });
  const io = {
    fetch: fetchMock as unknown as typeof fetch,
    log: (l: string) => out.push(l),
    sleep: async () => {},
    randomPassword: () => PASSWORD,
  };
  return { out, calls, io };
}

describe("mot de passe d'app_guest en production", () => {
  it("pose le mot de passe puis crée DATABASE_GUEST_URL en Production sensitive", async () => {
    const { calls, io } = setup();
    await run(ENV, io);

    expect(calls[0]!.url).toContain("/sql");
    expect(calls[0]!.body).toContain(
      "ALTER ROLE app_guest WITH LOGIN PASSWORD",
    );
    const post = calls.find(
      (c) => c.method === "POST" && c.url.includes("/env"),
    )!;
    expect(JSON.parse(post.body!)).toEqual({
      key: "DATABASE_GUEST_URL",
      value: withRole(OWNER_URL, "app_guest", PASSWORD),
      type: "sensitive",
      target: ["production"],
    });
  });

  it("met à jour la variable Production existante, ignore celles d'une branche ou d'une preview", async () => {
    const { calls, io } = setup([
      { id: "env_prod", key: "DATABASE_GUEST_URL", target: ["production"] },
      {
        id: "env_branch",
        key: "DATABASE_GUEST_URL",
        target: ["preview"],
        gitBranch: "feat/x",
      },
      { id: "env_other", key: "ABLY_API_KEY", target: ["production"] },
    ]);
    await run(ENV, io);

    const patches = calls.filter((c) => c.method === "PATCH");
    expect(patches).toHaveLength(1);
    expect(patches[0]!.url).toContain("/env/env_prod");
    expect(
      calls.some((c) => c.method === "POST" && c.url.includes("/env")),
    ).toBe(false);
  });

  it("masque mot de passe, URL, hôte et identifiants avant tout appel, n'affiche aucune valeur", async () => {
    const { out, calls, io } = setup();
    const firstCallAt: number[] = [];
    const original = io.fetch;
    io.fetch = (async (...args: Parameters<typeof fetch>) => {
      firstCallAt.push(out.length);
      return original(...args);
    }) as typeof fetch;
    await run(ENV, io);

    const masks = out
      .filter((l) => l.startsWith("::add-mask::"))
      .map((l) => l.slice(12));
    expect(masks).toEqual(
      expect.arrayContaining([
        PASSWORD,
        withRole(OWNER_URL, "app_guest", PASSWORD),
        "prj_fake",
        "team_fake",
        "ep-fake-9.eu-central-1.aws.neon.example",
      ]),
    );
    expect(firstCallAt[0]).toBe(masks.length);
    const visible = out.filter((l) => !l.startsWith("::add-mask::")).join("\n");
    expect(visible).not.toMatch(/ep-fake|npg_|tok_fake|prj_fake|team_fake/);
    expect(visible).not.toContain(PASSWORD);
    expect(calls.length).toBeGreaterThan(0);
  });

  it("échec du SQL : rien n'est posé dans Vercel", async () => {
    const { calls, io } = setup([], 500);
    await expect(run(ENV, io)).rejects.toThrow("HTTP 500");
    expect(calls.every((c) => c.url.includes("/sql"))).toBe(true);
  });

  it("refuse hors GitHub Actions et sans secret", async () => {
    await expect(
      run({ ...ENV, GITHUB_ACTIONS: undefined }, setup().io),
    ).rejects.toThrow("GitHub Actions");
    await expect(
      run({ ...ENV, VERCEL_TOKEN: undefined }, setup().io),
    ).rejects.toThrow("VERCEL_TOKEN");
    await expect(
      run({ ...ENV, DATABASE_URL: undefined }, setup().io),
    ).rejects.toThrow("DATABASE_URL");
  });
});
