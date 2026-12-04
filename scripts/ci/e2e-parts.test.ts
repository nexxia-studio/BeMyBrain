// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { balance, e2eSpecFiles, fileSeconds, rebuild } from "./e2e-parts.mjs";

const parts = JSON.parse(
  readFileSync(join(__dirname, "e2e-parts.json"), "utf8"),
) as {
  parts: number;
  files: Record<string, { part: number; seconds: number }>;
};
const complet = readFileSync(
  join(__dirname, "../../.github/workflows/e2e-complet.yml"),
  "utf8",
);
const e2e = readFileSync(
  join(__dirname, "../../.github/workflows/e2e.yml"),
  "utf8",
);

describe("répartition des e2e complets (e2e-parts.json)", () => {
  it("compte autant de parts que le workflow", () => {
    expect(complet).toContain("echo 'shards=[1,2,3,4]'");
    expect(complet).toContain(`echo 'count=${parts.parts}'`);
  });

  it("place chaque fichier e2e dans UNE part, sans entrée périmée", () => {
    // Un fichier absent du JSON ne tournerait nulle part : c'est le piège de cette répartition.
    expect(Object.keys(parts.files).sort()).toEqual(e2eSpecFiles());
    for (const { part } of Object.values(parts.files)) {
      expect(Number.isInteger(part)).toBe(true);
      expect(part).toBeGreaterThanOrEqual(1);
      expect(part).toBeLessThanOrEqual(parts.parts);
    }
  });

  it("n'a aucune part vide ; les charges sont à 15 % de leur moyenne (hors la part d'un fichier indivisible plus long que la moyenne)", () => {
    const load = Array.from({ length: parts.parts }, () => 0);
    for (const { part, seconds } of Object.values(parts.files))
      load[part - 1] += seconds;
    for (const l of load) expect(l).toBeGreaterThan(0);
    const biggest = Math.max(
      ...Object.values(parts.files).map((f) => f.seconds),
    );
    const average = load.reduce((a, b) => a + b, 0) / load.length;
    let others = load;
    if (biggest > average) {
      // Un fichier plus long que la moyenne est indivisible : sa part ne contient que lui.
      const heaviest = load.indexOf(Math.max(...load));
      expect(load[heaviest]).toBe(biggest);
      others = load.filter((_, i) => i !== heaviest);
    }
    const mean = others.reduce((a, b) => a + b, 0) / others.length;
    for (const l of others)
      expect(Math.abs(l - mean)).toBeLessThanOrEqual(mean * 0.15);
  });
});

describe("balance", () => {
  it("met le plus long d'abord dans la part la moins chargée", () => {
    expect(balance({ a: 10, b: 9, c: 5, d: 5 }, 2)).toEqual({
      a: 1,
      b: 2,
      c: 2,
      d: 1,
    });
  });
});

describe("fileSeconds", () => {
  it("additionne les tentatives, ignore la connexion, ne lit que fichiers et durées", () => {
    const report = {
      suites: [
        {
          suites: [
            {
              specs: [
                {
                  file: "a.spec.ts",
                  tests: [
                    {
                      projectName: "desktop",
                      results: [{ duration: 1500 }, { duration: 500 }],
                    },
                    { projectName: "mobile", results: [{ duration: 3000 }] },
                  ],
                },
                {
                  file: "auth.setup.ts",
                  tests: [
                    {
                      projectName: "setup-desktop",
                      results: [{ duration: 9000 }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(fileSeconds(report)).toEqual({ "e2e/a.spec.ts": 5 });
  });
});

describe("rebuild", () => {
  it("garde la durée notée d'un fichier non mesuré et reprend la mesure des autres", () => {
    const [first, second] = e2eSpecFiles();
    const next = rebuild(parts, [{ [first]: 7 }]);
    expect(next.files[first].seconds).toBe(7);
    expect(next.files[second].seconds).toBe(parts.files[second].seconds);
    expect(Object.keys(next.files)).toEqual(Object.keys(parts.files));
  });
});

// Étape « Choisir les fichiers de la part » de e2e.yml, jouée telle quelle sur un dépôt factice.
describe("étape « Choisir les fichiers de la part »", () => {
  const start = e2e.indexOf("- name: Choisir les fichiers de la part");
  const runStart =
    e2e.indexOf("        run: |\n", start) + "        run: |\n".length;
  const runEnd = e2e.indexOf("\n      - ", runStart);
  const script = e2e
    .slice(runStart, runEnd)
    .split("\n")
    .map((l) => l.slice(10))
    .join("\n");

  function play(shard: string, mode = "all", count = String(parts.parts)) {
    const root = mkdtempSync(join(tmpdir(), "e2e-parts-"));
    const temp = join(root, "temp");
    mkdirSync(join(root, "scripts/ci"), { recursive: true });
    mkdirSync(join(root, "e2e"));
    mkdirSync(temp);
    writeFileSync(
      join(root, "scripts/ci/e2e-parts.json"),
      readFileSync(join(__dirname, "e2e-parts.json")),
    );
    for (const f of e2eSpecFiles()) writeFileSync(join(root, f), "");
    for (const n of ["e2e-main.txt", "e2e-langue.txt"])
      writeFileSync(join(temp, n), "");
    writeFileSync(join(temp, "e2e-mode.txt"), `${mode}\n`);
    const run = spawnSync("bash", ["-c", script], {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        RUNNER_TEMP: temp,
        SHARD: shard,
        SHARD_COUNT: count,
      } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    });
    const read = (n: string) => readFileSync(join(temp, n), "utf8");
    const out = {
      status: run.status,
      stdout: run.stdout,
      mode: read("e2e-mode.txt").trim(),
      main: read("e2e-main.txt").split("\n").filter(Boolean),
      langue: read("e2e-langue.txt").split("\n").filter(Boolean),
    };
    rmSync(root, { recursive: true, force: true });
    return out;
  }

  it("chaque part reçoit ses fichiers, les parcours de langue dans la passe langue, et l'union couvre tout", () => {
    const all: string[] = [];
    for (let shard = 1; shard <= parts.parts; shard++) {
      const r = play(String(shard));
      expect(r.status).toBe(0);
      expect(r.mode).toBe("files");
      for (const f of [...r.main, ...r.langue])
        expect(parts.files[f].part).toBe(shard);
      const langueRegex = new RegExp(
        `(${/ACCOUNT_LOCALE_SPEC =\s*\/\(([^)]+)\)/.exec(readFileSync(join(__dirname, "../../playwright.config.ts"), "utf8"))![1]})\\.spec\\.ts$`,
      );
      for (const f of r.main) expect(f).not.toMatch(langueRegex);
      for (const f of r.langue)
        expect(f).toMatch(
          /(changer-de-langue|palette|todo-langue|todo-pro-langue|listes-langue)\.spec\.ts$/,
        );
      all.push(...r.main, ...r.langue);
    }
    expect(all.sort()).toEqual(e2eSpecFiles());
  });

  it("refuse un nombre de parts différent du JSON, et des fichiers demandés à la main", () => {
    expect(play("1", "all", "3").status).not.toBe(0);
    expect(play("1", "files").status).not.toBe(0);
  });
});
