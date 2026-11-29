// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { assertDevTarget, run, withEnvLine } from "./dev-guest-password.mjs";
import { withRole } from "./ci/neon-branch.mjs";

const url = (host: string) => `postgresql://u:p@${host}/neondb?sslmode=require`;
const DEV = "ep-dev-1-pooler.eu.neon.example";
const ENV = {
  DATABASE_URL: url(DEV),
  DATABASE_AUTHENTICATED_URL: url(DEV),
  DATABASE_TEST_URL: url("ep-test-2-pooler.eu.neon.example"),
  NEON_PRODUCTION_HOST: "ep-prod-3.eu.neon.example",
};
const PASSWORD = "ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56";

describe("cible de dev-guest-password", () => {
  it("accepte dev", () => {
    expect(assertDevTarget(ENV)).toBe(ENV.DATABASE_URL);
  });

  it("refuse la production, même en -pooler", () => {
    const env = {
      ...ENV,
      DATABASE_URL: url("ep-prod-3-pooler.eu.neon.example"),
    };
    expect(() => assertDevTarget(env)).toThrow("production");
  });

  it("refuse la branche test, GitHub Actions, Vercel et l'absence de garde-fou", () => {
    expect(() =>
      assertDevTarget({ ...ENV, DATABASE_TEST_URL: ENV.DATABASE_URL }),
    ).toThrow("DATABASE_TEST_URL");
    expect(() => assertDevTarget({ ...ENV, GITHUB_ACTIONS: "true" })).toThrow(
      "local",
    );
    expect(() => assertDevTarget({ ...ENV, VERCEL: "1" })).toThrow("local");
    expect(() =>
      assertDevTarget({ ...ENV, NEON_PRODUCTION_HOST: undefined }),
    ).toThrow("NEON_PRODUCTION_HOST");
  });

  it("refuse si l'URL de l'app ne vise pas le même endpoint", () => {
    const env = {
      ...ENV,
      DATABASE_AUTHENTICATED_URL: url("ep-autre-9.eu.neon.example"),
    };
    expect(() => assertDevTarget(env)).toThrow("même endpoint");
  });
});

describe("ligne .env", () => {
  it("remplace la ligne existante, garde le reste", () => {
    expect(withEnvLine("A=1\nDATABASE_GUEST_URL=old\nB=2\n", "new")).toBe(
      "A=1\nDATABASE_GUEST_URL=new\nB=2\n",
    );
  });
  it("ajoute en fin de fichier avec un retour à la ligne final", () => {
    expect(withEnvLine("A=1\n", "new")).toBe("A=1\nDATABASE_GUEST_URL=new\n");
    expect(withEnvLine("A=1", "new")).toBe("A=1\nDATABASE_GUEST_URL=new\n");
  });
  it("refuse une valeur multiligne", () => {
    expect(() => withEnvLine("A=1\n", "a\nb")).toThrow("multiligne");
  });
});

describe("run", () => {
  it("écrit DATABASE_GUEST_URL dans .env et n'affiche aucune valeur", async () => {
    const out: string[] = [];
    let written = "";
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    await run(ENV, {
      fetch: fetchMock as unknown as typeof fetch,
      log: (l) => out.push(l),
      readEnv: () => "A=1\n",
      writeEnv: (t) => (written = t),
      randomPassword: () => PASSWORD,
    });

    expect(written).toBe(
      `A=1\nDATABASE_GUEST_URL=${withRole(ENV.DATABASE_URL, "app_guest", PASSWORD)}\n`,
    );
    expect(out.join("\n")).not.toMatch(/ep-dev|postgresql|ab12cd/);
  });

  it("SQL en échec : .env intact", async () => {
    const writeEnv = vi.fn();
    const fetchMock = vi.fn(async () => new Response("{}", { status: 500 }));
    await expect(
      run(ENV, {
        fetch: fetchMock as unknown as typeof fetch,
        log() {},
        readEnv: () => "",
        writeEnv,
      }),
    ).rejects.toThrow("HTTP 500");
    expect(writeEnv).not.toHaveBeenCalled();
  });
});
