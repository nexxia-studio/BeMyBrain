// @vitest-environment node
// Verrous textuels sur les workflows de la CI (pas de parseur YAML : aucune dépendance ajoutée).
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const workflow = (name: string) =>
  readFileSync(join(process.cwd(), ".github/workflows", name), "utf8");

/** Bloc d'un job : de sa clé (indentation 2) jusqu'au job suivant. */
function job(source: string, id: string) {
  const start = source.indexOf(`\n  ${id}:\n`);
  if (start === -1) throw new Error(`job ${id} introuvable`);
  const rest = source.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[\w-]+:\n/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

describe("workflow CI", () => {
  it("nomme la branche Neon du run sans le numéro d'essai, pour qu'un job relancé vise la même", () => {
    const ci = workflow("ci.yml");

    expect(ci).toMatch(/CI_BRANCH: ci\/run-\$\{\{ github\.run_id \}\}\n/);
    expect(ci).not.toContain("github.run_attempt");
  });
});

describe("app_guest en CI", () => {
  const ci = workflow("ci.yml");
  const tests = job(ci, "tests");

  it("le mot de passe d'app_guest est posé après la migration, avant les tests, sans clé d'API", () => {
    const migrate = tests.indexOf("pnpm db:migrate:test");
    const guest = tests.indexOf("scripts/ci/guest-password.mjs");
    const suite = tests.indexOf("- run: pnpm test");

    expect(migrate).toBeGreaterThan(-1);
    expect(guest).toBeGreaterThan(migrate);
    expect(suite).toBeGreaterThan(guest);
    const step = tests.slice(
      tests.indexOf("- name: Poser le mot de passe d'app_guest"),
      suite,
    );
    expect(step).toContain("--guest-env DATABASE_TEST_GUEST_URL");
    expect(step).toContain('NODE_OPTIONS: ""');
    expect(step).toContain('BASH_ENV: ""');
    expect(step).not.toMatch(/secrets\./);
  });

  it("NEON_API_KEY reste avant pnpm install dans le job Tests", () => {
    expect(tests.lastIndexOf("secrets.NEON_API_KEY")).toBeLessThan(
      tests.indexOf("- run: pnpm install"),
    );
  });

  it("la preview reçoit DATABASE_GUEST_URL dans le job de publication, jamais dans le job de migration", () => {
    const preview = workflow("preview-database.yml");

    expect(job(preview, "publish-preview")).toContain(
      "--guest-env DATABASE_GUEST_URL",
    );
    expect(job(preview, "migrate-preview")).not.toContain("--guest-env");
  });

  it("aucune URL ni mot de passe d'app_guest en vars.* ou en clair dans un workflow", () => {
    for (const name of readdirSync(join(process.cwd(), ".github/workflows"))) {
      const text = workflow(name);
      expect(text, name).not.toMatch(/vars\.\w*GUEST/);
      expect(text, name).not.toMatch(/GUEST_(URL|PASSWORD): /);
    }
  });
});

describe("job e2e de la CI (BRAIN-75)", () => {
  const ci = workflow("ci.yml");
  const e2e = job(ci, "e2e");

  it("appelle le workflow réutilisable en smoke, après tests, sur la branche du run", () => {
    expect(e2e).toMatch(/\n {4}needs: tests\n/);
    expect(e2e).toMatch(/\n {4}uses: \.\/\.github\/workflows\/e2e\.yml\n/);
    expect(e2e).toMatch(
      /\n {6}ci_branch: ci\/run-\$\{\{ github\.run_id \}\}\n/,
    );
    expect(e2e).toMatch(/\n {6}suite: smoke\n/);
    expect(e2e).toMatch(/\n {6}create_branch: false\n/);
  });

  it("ne porte pas continue-on-error (interdit sur un job d'appel) et ne passe que les deux secrets Neon", () => {
    expect(e2e).not.toMatch(/\n {4}continue-on-error:/);
    expect(e2e).not.toContain("secrets: inherit");
    expect([...e2e.matchAll(/secrets\.(\w+)/g)].map((m) => m[1])).toEqual([
      "NEON_API_KEY",
      "NEON_PROJECT_ID",
    ]);
  });

  it("delete-ci-branch attend tests ET e2e", () => {
    expect(job(ci, "delete-ci-branch")).toMatch(
      /\n {4}needs: \[tests, e2e\]\n/,
    );
  });
});

/** Conventions communes aux workflows qui lancent les e2e sur une branche Neon éphémère. */
describe.each(["e2e.yml", "e2e-complet.yml"])("conventions de %s", (name) => {
  const source = workflow(name);

  it("permissions contents: read seules, jamais pull_request_target ; artefacts : blobs nettoyés seulement (aucun HTML), courte durée", () => {
    expect(source).toMatch(/\npermissions:\n {2}contents: read\n/);
    const code = source.replace(/^\s*#.*$/gm, "");
    expect(code).not.toMatch(/pull_request_target|workflow_run/);
    const uploads = [
      ...code.matchAll(
        /uses: actions\/upload-artifact@[0-9a-f]{40}[^\n]*\n {8}with:\n((?: {10}[^\n]*\n)+)/g,
      ),
    ];
    expect(uploads.length).toBe((code.match(/upload-artifact/g) ?? []).length);
    for (const [, withBlock] of uploads) {
      // Deux artefacts admis : les blobs nettoyés et le journal du serveur nettoyé (BRAIN-119). Jamais de trace.
      expect(withBlock).toMatch(
        /name: (?:blob-report|server-log)-\$\{\{ inputs\.shard \}\}\n/,
      );
      expect(withBlock).toMatch(/retention-days: 1\n/);
      expect(withBlock).not.toMatch(/trace|pw-/i);
    }
    // Aucun rapport HTML (erreurs et captures ARIA lisibles par tous), nulle part.
    expect(code).not.toMatch(
      /playwright-report|PLAYWRIGHT_HTML|reporter=html|,html/,
    );
    // Chaque envoi est lié à SON nettoyage : nom, dossier envoyé et condition exacts, et le nettoyage le précède.
    const steps = code.split(/\n(?= {6}- name: )/);
    const uploadSteps = steps.filter((st) => st.includes("upload-artifact"));
    expect(uploadSteps.length).toBe(uploads.length);
    const pairs = {
      "blob-report": {
        path: "path: ${{ runner.temp }}/blob-report\n",
        guard: "steps.scrub.outcome == 'success'",
        script: "node scripts/ci/scrub-blob.mjs",
      },
      "server-log": {
        path: "path: ${{ runner.temp }}/server-log\n",
        guard: "steps.scrub_server_log.outcome == 'success'",
        script: "node scripts/ci/scrub-server-log.mjs",
      },
    } as const;
    for (const st of uploadSteps) {
      const kind =
        /name: (blob-report|server-log)-\$\{\{ inputs\.shard \}\}\n/.exec(
          st,
        )?.[1] as keyof typeof pairs;
      expect(kind).toBeDefined();
      const pair = pairs[kind];
      expect(st).toContain(pair.path);
      expect(st).toMatch(/\n {8}if: [^\n]*/);
      expect(/\n {8}if: ([^\n]*)/.exec(st)?.[1]).toContain(pair.guard);
      const idx = code.indexOf(st);
      expect(code.slice(0, idx)).toContain(pair.script);
    }
    if (uploads.length > 0) {
      expect(code).toMatch(/id: scrub\n/);
      expect(code).toMatch(/id: scrub_server_log\n/);
    }
    expect(source).not.toMatch(/write-all|: write/);
  });

  it("n'utilise ni secrets: inherit ni vars.* hors noms Neon anodins", () => {
    expect(source).not.toContain("secrets: inherit");
    const used = [...source.matchAll(/\bvars\.(\w+)/g)].map((m) => m[1]);
    expect(
      used.filter(
        (v) =>
          ![
            "NEON_CI_PARENT_BRANCH",
            "NEON_DATABASE",
            "NEON_OWNER_ROLE",
          ].includes(v ?? ""),
      ),
    ).toEqual([]);
  });
});

describe("workflow réutilisable e2e.yml", () => {
  const source = workflow("e2e.yml");
  const e2e = job(source, "e2e");
  const at = (text: string) => e2e.indexOf(text);

  it("déclare workflow_call avec ses trois entrées et les deux seuls secrets Neon", () => {
    const head = source.slice(0, source.indexOf("\njobs:\n"));

    expect(head).toMatch(/\non:\n {2}workflow_call:\n/);
    for (const input of ["ci_branch", "suite", "create_branch"])
      expect(head).toMatch(new RegExp(`\\n {6}${input}:\\n`));
    expect(head).toMatch(/create_branch:[\s\S]*?type: boolean/);
    expect(head).toMatch(/\n {6}NEON_API_KEY:\n/);
    expect(head).toMatch(/\n {6}NEON_PROJECT_ID:\n/);
    expect([...source.matchAll(/secrets\.(\w+)/g)].map((m) => m[1])).toEqual([
      "NEON_API_KEY",
      "NEON_PROJECT_ID",
    ]);
  });

  it("refuse une PR de fork en première étape", () => {
    expect(e2e).toContain("head.repo.full_name != github.repository");
    expect(at("- name: Refuser une PR de fork")).toBeLessThan(
      at("actions/checkout@"),
    );
  });

  it("délai de 15 min en smoke, 60 min en full (entier ou par part), 50 min pour Playwright", () => {
    expect(e2e).toMatch(
      /\n {4}timeout-minutes: \$\{\{ inputs\.suite == 'full' && 60 \|\| 15 \}\}\n/,
    );
    const playwright = e2e.slice(
      e2e.indexOf("- name: E2E ordinateur et mobile"),
      e2e.indexOf("- name: E2E langue"),
    );
    expect(playwright).toMatch(/\n {8}timeout-minutes: 50\n/);
  });

  it("la clé d'API Neon n'existe que dans l'étape de création, avant pnpm install", () => {
    expect(e2e.match(/secrets\./g)).toHaveLength(2);
    expect(e2e.lastIndexOf("secrets.NEON_PROJECT_ID")).toBeLessThan(
      at("- run: pnpm install --frozen-lockfile"),
    );
    expect(at("--owner-env DATABASE_URL")).toBeLessThan(
      at("- run: pnpm install"),
    );
    expect(e2e).toContain("--app-env DATABASE_AUTHENTICATED_URL");
    expect(e2e).toContain("--auth-env");
  });

  it("les entrées passent par l'environnement, jamais interpolées dans un script", () => {
    const runs = [
      ...e2e.matchAll(/\n {8}run: [|>]?\n?([\s\S]*?)(?=\n {6}- |\n {6}# |$)/g),
    ];

    expect(runs.length).toBeGreaterThan(10);
    for (const [block] of runs) expect(block).not.toContain("${{");
    expect(e2e).toContain("CI_BRANCH: ${{ inputs.ci_branch }}");
  });

  it("chaque étape à commande vide NODE_OPTIONS et BASH_ENV", () => {
    const steps = e2e
      .split("\n      - ")
      .filter((step) => /\n {8}run:/.test(step));

    expect(steps.length).toBeGreaterThanOrEqual(14);
    for (const step of steps) {
      expect(step).toContain('NODE_OPTIONS: ""');
      expect(step).toContain('BASH_ENV: ""');
    }
  });

  it("autorise l'inscription sur la branche du run, dans l'étape à clé d'API, avant pnpm install", () => {
    const step = e2e.slice(
      at("- name: Créer ou retrouver la branche Neon du run"),
      at("- run: pnpm install"),
    );

    expect(step).toContain('allow-sign-up "$CI_BRANCH"');
    expect(step.indexOf("neon-branch.mjs create")).toBeLessThan(
      step.indexOf("allow-sign-up"),
    );
    expect(e2e.match(/allow-sign-up/g)).toHaveLength(1);
  });

  it("enchaîne : branche, install, migration, app_guest, compte e2e, seed, secrets, build, serveur, e2e, durées", () => {
    const order = [
      "scripts/ci/neon-branch.mjs create",
      "- run: pnpm install --frozen-lockfile",
      "run: pnpm db:migrate",
      "scripts/ci/guest-password.mjs",
      "scripts/ci/e2e-account.mjs",
      "scripts/seed.ts",
      "openssl rand -hex 32",
      "openssl rand -base64 32",
      "run: pnpm build",
      "next start -p 3100",
      "--project=desktop --project=mobile",
      "--project=langue --no-deps",
      "scripts/ci/e2e-durations.mjs",
    ].map(at);

    expect(order.every((index) => index > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(e2e).toContain("--guest-env DATABASE_GUEST_URL");
    expect(e2e).toContain("E2E_BASE_URL: http://localhost:3100");
  });

  it("déclare shard et shard_count (nombres, défaut : pas de découpage) et les borne avant toute branche", () => {
    const head = source.slice(0, source.indexOf("\njobs:\n"));

    expect(head).toMatch(/\n {6}shard:\n[\s\S]*?default: 0\n {8}type: number/);
    expect(head).toMatch(
      /\n {6}shard_count:\n[\s\S]*?default: 1\n {8}type: number/,
    );
    const check = e2e.slice(
      at("- name: Vérifier la suite demandée"),
      at("- uses: actions/checkout"),
    );
    expect(check).toContain("SHARD: ${{ inputs.shard }}");
    expect(check).toContain("^[0-9]$");
    expect(check).toContain("^[1-8]$");
    expect(check).toContain('SUITE" != full');
  });

  it("chaque part a son compte e2e (--part), départs échelonnés, avant la création du compte", () => {
    const account = e2e.slice(
      at("- name: Créer le compte e2e"),
      at("- name: Créer le workspace"),
    );
    expect(account).toContain('args+=(--part "$SHARD")');
    expect(account).toContain("SHARD: ${{ inputs.shard }}");
    const stagger = e2e.slice(
      at("- name: Échelonner le départ des parts"),
      at("- name: Créer le compte e2e"),
    );
    expect(stagger).toContain("if: inputs.shard > 1");
    expect(stagger).toContain("sleep $(( (SHARD - 1) * 20 ))");
    expect(stagger).toContain('NODE_OPTIONS: ""');
    expect(account).toContain("id: account");
  });

  it("échelonne la création des branches (15 s par part) avant l'étape qui porte les secrets d'API", () => {
    const step = e2e.slice(
      at("- name: Échelonner la création des branches"),
      at("- name: Créer ou retrouver la branche Neon du run"),
    );
    expect(step).toContain("if: inputs.shard > 1");
    expect(step).toContain("sleep $(( (SHARD - 1) * 15 ))");
    expect(step).not.toMatch(/secrets\./);
  });

  it("branche de part : TTL court (2 h) et délai de 60 min quand la suite est découpée", () => {
    expect(e2e).toContain(
      "TTL_HOURS: ${{ inputs.create_branch && inputs.shard == 0 && 3 || 2 }}",
    );
    expect(e2e).toContain(
      "timeout-minutes: ${{ inputs.suite == 'full' && 60 || 15 }}",
    );
  });

  it("restaure le navigateur Playwright AVANT la branche Neon, l'install et tout secret, clé sur sa version", () => {
    const restore = e2e
      .slice(at("- name: Restaurer le navigateur Playwright"))
      .split("\n      # ")[0];
    expect(restore).toMatch(
      /uses: actions\/cache\/restore@[0-9a-f]{40} # v[\d.]+\n/,
    );
    expect(restore).toContain("path: ~/.cache/ms-playwright");
    expect(restore).toContain(
      "key: playwright-${{ runner.os }}-${{ steps.playwright_version.outputs.version }}",
    );
    expect(at("- name: Version de Playwright")).toBeLessThan(
      at("- name: Restaurer le navigateur Playwright"),
    );
    for (const later of [
      "- name: Créer ou retrouver la branche Neon du run",
      "- run: pnpm install --frozen-lockfile",
      "- name: Générer le secret de cookie Neon Auth",
    ])
      expect(at("- name: Restaurer le navigateur Playwright")).toBeLessThan(
        at(later),
      );
    // La version vient du verrou, sans lancer de code de dépendance.
    expect(e2e).toContain("pnpm-lock.yaml | sed");
    expect(e2e).not.toContain("playwright --version");
  });

  it("sauvegarde le cache juste après l'installation de Chromium, seulement sur un cache manquant", () => {
    const save = e2e
      .slice(at("- name: Enregistrer le navigateur Playwright en cache"))
      .split("\n      - ")[0];
    expect(save).toContain(
      "if: steps.playwright_cache.outputs.cache-hit != 'true'",
    );
    expect(save).toContain("path: ~/.cache/ms-playwright");
    expect(save).toContain(
      "key: playwright-${{ runner.os }}-${{ steps.playwright_version.outputs.version }}",
    );
    expect(save).toMatch(/uses: actions\/cache\/save@[0-9a-f]{40} # v[\d.]+\n/);
    expect(at("- name: Installer Chromium")).toBeLessThan(
      at("- name: Enregistrer le navigateur Playwright en cache"),
    );
    expect(e2e).toContain("playwright install-deps chromium");
    expect(e2e).not.toMatch(/uses: actions\/cache@/);
  });

  it("répartit par fichiers (jamais --shard), blob seulement si SHARD > 0", () => {
    const sharding = (pass: string) =>
      e2e.slice(at(`- name: ${pass}`)).split("pnpm e2e")[0];
    const desktop = sharding("E2E ordinateur et mobile");
    const langue = sharding("E2E langue");
    expect(e2e).not.toMatch(/args\+=\("--shard/);
    expect(e2e).not.toContain("--pass-with-no-tests");
    const choose = e2e
      .slice(at("- name: Choisir les fichiers de la part"))
      .split("\n      - ")[0];
    expect(choose).toContain(
      "if: inputs.suite == 'full' && inputs.shard > 0 && inputs.shard_count > 1",
    );
    expect(choose).toContain("scripts/ci/e2e-parts.json");
    expect(choose).toContain('echo files > "$RUNNER_TEMP/e2e-mode.txt"');
    for (const pass of [desktop, langue]) {
      expect(pass).toContain("reporters=github,json");
      expect(pass).toContain(
        'if [ "$SHARD" -gt 0 ]; then reporters+=,blob; fi',
      );
      expect(pass).toContain('--reporter="$reporters"');
    }
    expect(e2e).not.toContain("--reporter=github,json,blob");
    expect(e2e).toContain(
      "PLAYWRIGHT_BLOB_OUTPUT_DIR: ${{ runner.temp }}/blob-desktop-mobile",
    );
    expect(e2e).toContain(
      "PLAYWRIGHT_BLOB_OUTPUT_DIR: ${{ runner.temp }}/blob-langue",
    );
    expect(e2e).toContain(
      "PLAYWRIGHT_BLOB_OUTPUT_NAME: report-${{ inputs.shard }}-desktop-mobile.zip",
    );
    expect(e2e).toContain(
      "PLAYWRIGHT_BLOB_OUTPUT_NAME: report-${{ inputs.shard }}-langue.zip",
    );
    expect(e2e).toContain("--workers=1");
  });

  it("dépose les blobs de la part en artefact blob-report-<i>, même en échec, hors smoke", () => {
    const from = at("- name: Rassembler les rapports blob de la part");
    const step = e2e.slice(from, at("- name: Contexte des échecs e2e"));

    // Rassembler et nettoyer : seulement si le compte e2e a été créé (sinon pas de blob, et le nettoyage échouerait
    // sur des variables absentes en masquant la vraie cause) ; envoyer : seulement après un nettoyage réussi.
    const started =
      "if: always() && inputs.shard > 0 && steps.account.outcome == 'success'";
    expect(step.split(started)).toHaveLength(3);
    expect(step).toContain(
      "if: always() && inputs.shard > 0 && steps.scrub.outcome == 'success'",
    );
    // Ordre : rassembler, nettoyer (script vérifié), envoyer.
    const order = [
      "Rassembler les rapports blob",
      "Nettoyer les rapports blob",
      "Envoyer les rapports blob",
    ].map((n) => step.indexOf(`- name: ${n}`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(step).toContain(
      'node scripts/ci/scrub-blob.mjs "$RUNNER_TEMP/blob-report"',
    );
    expect(step).toContain("name: blob-report-${{ inputs.shard }}");
    expect(step).toContain("retention-days: 1");
    expect(step).not.toMatch(/secrets\./);
    // Durées par part : smoke seulement (la suite full est résumée une fois, fusionnée).
    expect(e2e).toContain("if: always() && inputs.suite == 'smoke'");
  });

  it("lance next start sans l'URL propriétaire et masque la clé de partage et le secret de cookie", () => {
    expect(e2e).toMatch(
      /env -u DATABASE_URL \.\/node_modules\/\.bin\/next start/,
    );
    expect(e2e).not.toContain("ABLY_API_KEY=");
    for (const [from, to] of [
      ["openssl rand -base64 32", "- name: Construire l'app"],
      ["openssl rand -hex 32", "- name: Générer la clé des jetons"],
    ] as const) {
      const step = e2e.slice(at(from), at(to));
      expect(step.indexOf("::add-mask::")).toBeGreaterThan(-1);
      expect(step.indexOf("::add-mask::")).toBeLessThan(
        step.indexOf("GITHUB_ENV"),
      );
    }
  });

  it("smoke : @smoke, sans nouvelle tentative ; full : tout sauf @ably ; les deux passes excluent @ably", () => {
    expect(e2e.match(/--grep-invert @ably/g)).toHaveLength(2);
    expect(e2e.match(/--retries=0 --grep @smoke/g)).toHaveLength(2);
    expect(e2e.match(/if \[ "\$SUITE" = smoke \]/g)).toHaveLength(2);
    expect(e2e).toContain("--workers=1");
    expect(e2e).toContain("--project=langue --no-deps");
  });

  it("smoke bloquant : aucun continue-on-error, ni sur le job d'appel ni sur les étapes de test", () => {
    expect(source).not.toMatch(/continue-on-error/);
    expect(e2e).not.toMatch(/continue-on-error/);
  });

  it("écrit les durées par le reporter json en ligne de commande, lues en always()", () => {
    expect(e2e.match(/reporters=github,json\n/g)).toHaveLength(2);
    expect(
      e2e.match(/PLAYWRIGHT_JSON_OUTPUT_NAME: \$\{\{ runner\.temp \}\}\//g),
    ).toHaveLength(2);
    const step = e2e.slice(at("- name: Durées des e2e"), at("- name: Journal"));
    expect(step).toContain("if: always()");
    expect(step).toContain("node scripts/ci/e2e-durations.mjs");
    expect(step).not.toMatch(/secrets\./);
  });

  it("affiche la fin du journal du serveur en cas d'échec, masquée", () => {
    // Dernière étape : le serveur est arrêté plus tôt (avant la copie du journal envoyé, BRAIN-119).
    const step = e2e.slice(at("- name: Journal du serveur (échec)"));

    expect(step).toContain("failure()");
    expect(step).toContain("tail -n");
    expect(step).toContain("[url masquée]");
    expect(step).toContain("[hôte masqué]");
  });

  it("arrête le serveur par son PID, même en échec, jamais par pkill", () => {
    expect(e2e).not.toMatch(/pkill|killall/);
    const from = e2e.lastIndexOf("- name: Arrêter le serveur");
    const stop = e2e.slice(from, e2e.indexOf("      # ", from));
    // Arrêté avant le nettoyage du journal envoyé en artefact.
    expect(from).toBeLessThan(at("- name: Nettoyer le journal du serveur"));

    expect(stop).toContain("if: always()");
    expect(stop).toMatch(/kill "\$\(cat /);
  });
});

describe("workflow e2e-complet.yml", () => {
  const source = workflow("e2e-complet.yml");
  const call = job(source, "e2e");
  const cleanup = job(source, "delete-ci-branch");

  it("se déclenche la nuit sur main (cron), à la main et sur label de PR", () => {
    const on = source.slice(
      source.indexOf("\non:\n"),
      source.indexOf("\npermissions:"),
    );

    expect(on).toMatch(/schedule:\n {4}- cron: "\d+ \d+ \* \* \*"/);
    expect(on).toContain("workflow_dispatch:");
    expect(on).toMatch(
      /pull_request:\n {4}types: \[labeled, synchronize, reopened\]/,
    );
    expect(on).not.toContain("push:");
  });

  it("n'exécute une PR que si elle porte le label e2e-complet", () => {
    expect(call).toContain(
      "if: github.event_name != 'pull_request' || contains(github.event.pull_request.labels.*.name, 'e2e-complet')",
    );
  });

  it("appelle e2e.yml en full, sur sa propre branche créée avec un TTL, secrets nommés", () => {
    expect(call).toMatch(/\n {4}uses: \.\/\.github\/workflows\/e2e\.yml\n/);
    expect(call).toMatch(
      /\n {6}ci_branch: ci\/e2e-\$\{\{ github\.run_id \}\}-\$\{\{ matrix\.shard \}\}\n/,
    );
    expect(call).toMatch(/\n {6}suite: full\n/);
    expect(call).toMatch(/\n {6}create_branch: true\n/);
    expect(call).not.toMatch(/\n {4}continue-on-error:/);
    expect([...call.matchAll(/secrets\.(\w+)/g)].map((m) => m[1])).toEqual([
      "NEON_API_KEY",
      "NEON_PROJECT_ID",
    ]);
  });

  it("découpe en 4 parts : matrice, plan par la saisie « fichiers » lue par env, fail-fast désactivé", () => {
    const plan = job(source, "plan");

    expect(call).toMatch(/\n {4}needs: plan\n/);
    expect(call).toMatch(/\n {6}fail-fast: false\n/);
    expect(call).toContain("shard: ${{ fromJSON(needs.plan.outputs.shards) }}");
    expect(call).toContain("shard: ${{ matrix.shard }}");
    expect(call).toContain(
      "shard_count: ${{ fromJSON(needs.plan.outputs.count) }}",
    );
    expect(plan).toContain("echo 'shards=[1,2,3,4]'");
    expect(plan).toContain("echo 'count=4'");
    // Run ciblé : une seule part, pas de découpage.
    expect(plan).toContain("echo 'shards=[1]'");
    expect(plan).toContain("echo 'count=1'");
    expect(plan).toContain("FILES: ${{ inputs.fichiers }}");
    expect(plan).not.toMatch(/secrets\./);
    expect(plan).toContain('NODE_OPTIONS: ""');
    expect(plan).toContain('BASH_ENV: ""');
  });

  it("supprime les 4 branches en always(), sans installation, hors PR de fork, sans arrêter la boucle", () => {
    expect(cleanup).toMatch(/\n {4}needs: e2e\n/);
    expect(cleanup).toContain("always()");
    expect(cleanup).toContain(
      "github.event.pull_request.head.repo.full_name == github.repository",
    );
    expect(cleanup).toContain("for part in 1 2 3 4; do");
    expect(cleanup).toContain(
      'node scripts/ci/neon-branch.mjs delete "ci/e2e-$RUN_ID-$part" || status=1',
    );
    expect(cleanup).toContain('exit "$status"');
    expect(cleanup).toContain("RUN_ID: ${{ github.run_id }}");
    expect(cleanup).not.toMatch(/pnpm|npm |npx|corepack|cache:/);
    expect(cleanup).toContain('NODE_OPTIONS: ""');
    expect(cleanup).toContain('BASH_ENV: ""');
  });

  it("fusionne les blobs : durées publiées, aucun rapport HTML, échec si une part n'est pas verte, aucun secret d'API", () => {
    const merge = job(source, "merge-reports");

    expect(merge).toMatch(/\n {4}needs: e2e\n/);
    expect(merge).toContain("!cancelled() && needs.e2e.result != 'skipped'");
    expect(merge).toContain("pattern: blob-report-*");
    expect(merge).toContain("merge-multiple: true");
    expect(merge).toContain("playwright merge-reports --reporter=json");
    expect(merge).not.toMatch(/upload-artifact|playwright-report|html/i);
    expect(merge).toContain("node scripts/ci/e2e-durations.mjs");
    expect(merge).toContain("PARTS_RESULT: ${{ needs.e2e.result }}");
    expect(merge).toMatch(/PARTS_RESULT" != success/);
    expect(merge).not.toMatch(/secrets\.|NEON_/);
    const steps = merge
      .split("\n      - ")
      .filter((step) => /\n {8}run:/.test(step) && !/pnpm install/.test(step));
    expect(steps.length).toBeGreaterThanOrEqual(3);
    for (const step of steps) {
      expect(step).toContain('NODE_OPTIONS: ""');
      expect(step).toContain('BASH_ENV: ""');
    }
  });

  it("aucun secret en clair ni en vars.* : seuls les deux secrets Neon, dans l'appel et la suppression", () => {
    const used = [...source.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]);

    expect(new Set(used)).toEqual(new Set(["NEON_API_KEY", "NEON_PROJECT_ID"]));
    expect(source).not.toMatch(/\bvars\./);
    expect(job(source, "merge-reports")).not.toContain("secrets.");
  });

  it("une seule suite complète à la fois : groupe commun, sans annulation ; groupe à part pour une PR sans étiquette", () => {
    const concurrency = source.slice(
      source.indexOf("\nconcurrency:\n"),
      source.indexOf("\njobs:\n"),
    );

    expect(concurrency).toContain(
      "group: ${{ (github.event_name == 'pull_request' && (!contains(github.event.pull_request.labels.*.name, 'e2e-complet') || github.event.pull_request.head.repo.full_name != github.repository)) && format('e2e-complet-sautee-{0}', github.event.pull_request.number) || 'e2e-complet-suite' }}",
    );
    expect(concurrency).toContain(
      "!contains(github.event.pull_request.labels.*.name, 'e2e-complet')",
    );
    expect(concurrency).toContain("e2e-complet-sautee-{0}");
    expect(concurrency).toMatch(/\n {2}cancel-in-progress: false\n/);
    expect(concurrency).not.toContain("cancel-in-progress: true");
  });
});

describe("workflow des previews", () => {
  const source = workflow("preview-database.yml");

  it("migre sans publier l'URL app_backend, inutile à la migration", () => {
    const migrate = job(source, "migrate-preview");

    expect(migrate).toContain("--owner-env DATABASE_URL");
    expect(migrate).not.toContain("--app-env");
  });

  it("nettoie aussi après un échec de publication, pas seulement de migration", () => {
    const cleanup = job(source, "delete-preview");

    expect(cleanup).toMatch(/needs: \[migrate-preview, publish-preview\]/);
    expect(cleanup).toContain("needs.migrate-preview.result == 'failure'");
    expect(cleanup).toContain("needs.publish-preview.result == 'failure'");
    expect(cleanup).toContain("github.event.action == 'closed'");
    expect(cleanup).toContain(
      "github.event.pull_request.head.repo.full_name == github.repository",
    );
    expect(cleanup).toContain(
      "github.head_ref != github.event.repository.default_branch",
    );
  });
});

describe("workflow de production", () => {
  const source = workflow("migrate-production.yml");
  const migrate = job(source, "migrate-production");
  const deploy = job(source, "deploy-production");
  /** Permissions d'un job : bloc à l'indentation 4, commentaires compris, jusqu'à la clé suivante. */
  const permissions = (block: string) =>
    /\n {4}permissions:\n((?: {6}.*\n)+)/
      .exec(block)?.[1]
      ?.replace(/^ {6}#.*\n/gm, "");

  it("deux jobs, dans l'ordre : migration puis déploiement", () => {
    const jobs = source.slice(source.indexOf("\njobs:\n"));
    const ids = [...jobs.matchAll(/^ {2}([\w-]+):\n/gm)].map((m) => m[1]);

    expect(ids).toEqual(["migrate-production", "deploy-production"]);
  });

  it("n'utilise plus l'action vercel/repository-dispatch ni aucun commit status", () => {
    expect(source).not.toContain("vercel/repository-dispatch");
    expect(source).not.toContain("gh api");
    expect(source).not.toContain("/statuses/");
    expect(source).not.toContain("Migrer la production");
  });

  it("se déclenche seulement au push sur main", () => {
    const head = source.slice(source.indexOf("\non:\n"));
    const trigger = head.slice(0, head.indexOf("\n\n", 1));

    expect(trigger).toBe("\non:\n  push:\n    branches: [main]");
    expect(source).not.toMatch(
      /workflow_dispatch|pull_request_target|workflow_run|pull_request:/,
    );
  });

  it("la migration n'attend rien, porte un nom affiché propre et ne pose aucun statut", () => {
    expect(migrate).not.toMatch(/\n {4}needs:/);
    expect(migrate).toMatch(/\n {4}name: Migration production \(job\)\n/);
    expect(migrate).not.toContain("GH_TOKEN");
  });

  it("la migration et le déploiement portent seuls l'environnement production, avec contents: read seul", () => {
    expect(migrate).toMatch(/\n {4}environment: production\n/);
    expect(deploy).toMatch(/\n {4}environment: production\n/);
    expect(permissions(migrate)).toBe("      contents: read\n");
    expect(permissions(deploy)).toBe("      contents: read\n");
    expect(source.match(/\n {4}environment:/g)).toHaveLength(2);
  });

  it("deploy-production attend migrate-production, sans always() ni continue-on-error", () => {
    expect(deploy).toMatch(/\n {4}needs: migrate-production\n/);
    expect(deploy).toMatch(/\n {4}name: Déploiement production\n/);
    expect(deploy).toMatch(/\n {4}timeout-minutes: 30\n/);
    expect(deploy).not.toContain("always()");
    expect(deploy).not.toContain("continue-on-error");
    expect(deploy).not.toMatch(/\n {4}if:/);
  });

  it("deploy-production lance le script avec toutes les variables qu'il lit, sans installation", () => {
    expect(deploy).toContain("node scripts/ci/vercel-production-deploy.mjs");
    // GITHUB_REPOSITORY et GITHUB_STEP_SUMMARY viennent du runner : aucun `env:` ne les surcharge.
    expect(deploy).not.toMatch(/GITHUB_REPOSITORY:|GITHUB_STEP_SUMMARY/);
    for (const line of [
      "VERCEL_TOKEN: ${{ secrets.VERCEL_PRODUCTION_TOKEN }}",
      "VERCEL_PROJECT_ID: ${{ secrets.VERCEL_PROJECT_ID }}",
      "VERCEL_TEAM_ID: ${{ secrets.VERCEL_TEAM_ID }}",
      "SHA: ${{ github.sha }}",
      "GITHUB_REPOSITORY_ID: ${{ github.repository_id }}",
      "GH_TOKEN: ${{ github.token }}",
      "DEFAULT_GIT_BRANCH: ${{ github.event.repository.default_branch }}",
      'NODE_OPTIONS: ""',
      'BASH_ENV: ""',
    ]) {
      expect(deploy).toContain(line);
    }
    expect(deploy).not.toMatch(/pnpm|npm |npx|corepack|cache:/);
  });

  it("deploy-production : jeton Vercel dans l'env de l'étape seule, aucun env au niveau du job, aucun jeton persisté", () => {
    const step = deploy.slice(deploy.indexOf("- name: Déployer la production"));

    expect(step).toContain(
      "VERCEL_TOKEN: ${{ secrets.VERCEL_PRODUCTION_TOKEN }}",
    );
    expect(deploy).not.toMatch(/\n {4}env:/);
    expect(deploy).toMatch(
      /actions\/checkout@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}persist-credentials: false\n/,
    );
  });

  it("VERCEL_PRODUCTION_TOKEN n'apparaît que dans deploy-production, jamais VERCEL_TOKEN en secret", () => {
    expect(source.match(/secrets\.VERCEL_PRODUCTION_TOKEN/g)).toHaveLength(1);
    expect(deploy).toContain("secrets.VERCEL_PRODUCTION_TOKEN");
    expect(source).not.toContain("secrets.VERCEL_TOKEN");
    expect(source).not.toMatch(/secrets\[\s*['"]VERCEL_/);
  });

  it("DATABASE_URL et SEED_OWNER_USER_ID n'apparaissent que dans migrate-production", () => {
    expect(deploy).not.toMatch(/DATABASE_URL|SEED_OWNER_USER_ID/);
    expect(migrate).toContain("secrets.DATABASE_URL");
  });

  it("le groupe de concurrence reste migrate-production, sans annulation", () => {
    expect(source).toMatch(
      /\nconcurrency:\n(?: {2}#.*\n)* {2}group: migrate-production\n {2}cancel-in-progress: false\n/,
    );
  });

  it("le seed lit l'id du propriétaire dans un secret, masqué dans le journal", () => {
    const seedEnv = migrate.slice(migrate.indexOf("name: Seed"));

    expect(seedEnv).toContain(
      "SEED_OWNER_USER_ID: ${{ secrets.SEED_OWNER_USER_ID }}",
    );
  });

  it("aucune permission large dans le workflow", () => {
    expect(source).not.toMatch(
      /actions: read|contents: write|id-token|pull-requests|deployments|write-all/,
    );
  });
});

describe("workflow du mot de passe app_guest en production", () => {
  const source = workflow("guest-password-production.yml");

  it("à la main seulement, sur main, dans l'environnement production, permissions minimales", () => {
    expect(source).toMatch(
      /\non:\n {2}workflow_dispatch:\n\npermissions:\n {2}contents: read\n/,
    );
    expect(source).not.toMatch(/pull_request|push:|schedule:|workflow_run/);
    expect(source).toContain("if: github.ref == 'refs/heads/main'");
    expect(source.match(/\n {4}environment: production\n/g)).toHaveLength(1);
    expect(source).not.toMatch(/write-all|contents: write|id-token|statuses/);
  });

  it("aucune installation, toute action épinglée par SHA, aucune persistance d'identifiants", () => {
    expect(source).not.toMatch(/pnpm|npm |npx|corepack|cache:/);
    const uses = [...source.matchAll(/^\s*- uses: (.+)$/gm)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const use of uses) expect(use).toMatch(/@[0-9a-f]{40} # v[\d.]+$/);
    expect(source).toContain("persist-credentials: false");
  });

  it("la base et le jeton Vercel vont à l'étape qui en a besoin, jamais au niveau du job, rien dans GITHUB_ENV", () => {
    const [first, second] = source.split("- name: Redéployer la production");
    expect(first).toContain("DATABASE_URL: ${{ secrets.DATABASE_URL }}");
    expect(first).toContain(
      "VERCEL_TOKEN: ${{ secrets.VERCEL_PRODUCTION_TOKEN }}",
    );
    expect(second).not.toContain("DATABASE_URL");
    expect(second).toContain(
      "VERCEL_TOKEN: ${{ secrets.VERCEL_PRODUCTION_TOKEN }}",
    );
    expect(source).not.toMatch(/\n {4}env:/);
    expect(source).not.toMatch(/GITHUB_ENV|GITHUB_OUTPUT|::set-output/);
    expect(source).not.toContain("secrets.VERCEL_TOKEN");
    expect(source.indexOf("guest-password-production.mjs")).toBeLessThan(
      source.indexOf("vercel-production-deploy.mjs"),
    );
  });

  it("redéploie avec les variables que le script de déploiement lit, NODE_OPTIONS et BASH_ENV vidés", () => {
    for (const line of [
      "SHA: ${{ github.sha }}",
      "GITHUB_REPOSITORY_ID: ${{ github.repository_id }}",
      "GH_TOKEN: ${{ github.token }}",
      "DEFAULT_GIT_BRANCH: ${{ github.event.repository.default_branch }}",
    ])
      expect(source).toContain(line);
    expect(source.match(/NODE_OPTIONS: ""/g)).toHaveLength(2);
    expect(source.match(/BASH_ENV: ""/g)).toHaveLength(2);
  });

  it("partage le groupe de concurrence de la migration, sans annulation", () => {
    expect(source).toMatch(
      /group: migrate-production\n {2}cancel-in-progress: false/,
    );
  });
});

describe("tous les workflows", () => {
  const names = readdirSync(join(process.cwd(), ".github/workflows")).filter(
    (name) => /\.ya?ml$/.test(name),
  );

  it("statuses: write n'existe dans aucun workflow", () => {
    const withStatuses = names.filter((name) =>
      /^\s*statuses:\s*write/m.test(workflow(name)),
    );

    expect(withStatuses).toEqual([]);
  });

  it("aucun workflow n'a write-all ni de permission statuses, sous aucune forme", () => {
    const wide = names.filter((name) => {
      const text = workflow(name);
      return /write-all/.test(text) || /^\s*permissions:.*statuses/m.test(text);
    });

    expect(wide).toEqual([]);
  });

  it("aucun workflow ne pose de commit status (gh api, /statuses/)", () => {
    const withStatusCalls = names.filter((name) =>
      /gh api[^\n]*statuses|\/statuses\//.test(workflow(name)),
    );

    expect(withStatusCalls).toEqual([]);
  });

  it("ne lit en vars.* que des noms Neon anodins : une variable n'est jamais masquée dans les journaux", () => {
    const anodyne = [
      "NEON_CI_PARENT_BRANCH",
      "NEON_DATABASE",
      "NEON_OWNER_ROLE",
    ];

    const used = names.flatMap((name) =>
      [...workflow(name).matchAll(/\bvars\.(\w+)/g)].map((match) => match[1]),
    );

    expect(used.filter((name) => !anodyne.includes(name ?? ""))).toEqual([]);
  });

  it("toute action tierce est épinglée par SHA de commit complet", () => {
    for (const name of names) {
      const uses = [
        ...workflow(name).matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm),
      ].map((match) => match[1] ?? "");
      for (const ref of uses.filter((ref) => !ref.startsWith("./"))) {
        expect(ref, `${name} : ${ref}`).toMatch(
          /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/,
        );
      }
    }
  });
});

describe("run ciblé des e2e (champ « fichiers »)", () => {
  const e2e = workflow("e2e.yml");
  const complet = workflow("e2e-complet.yml");

  /** Corps `run:` de l'étape de validation. */
  const validation = (() => {
    const start = e2e.indexOf("- name: Valider les fichiers e2e demandés");
    const run =
      e2e.indexOf("        run: |\n", start) + "        run: |\n".length;
    const end = Math.min(
      ...[
        e2e.indexOf("\n      - ", run),
        e2e.indexOf("\n      # ", run),
      ].filter((i) => i >= 0),
    );
    return e2e
      .slice(run, end)
      .split("\n")
      .map((l) => l.slice(10))
      .join("\n");
  })();

  it("ne lit la valeur saisie que par env: ou with:, jamais dans un run:", () => {
    for (const [name, text] of [
      ["e2e.yml", e2e],
      ["e2e-complet.yml", complet],
    ] as const) {
      for (const m of text.matchAll(
        /\$\{\{[^}]*inputs(?:\.|\[['"])(?:fichiers|files)[^}]*\}\}/g,
      )) {
        const before = text.slice(0, m.index);
        const line = before.slice(before.lastIndexOf("\n") + 1);
        expect(line, name).toMatch(/^\s+(FILES|files): $/);
      }
    }
    expect(e2e).toContain("FILES: ${{ inputs.files }}");
    expect(complet).toContain("files: ${{ inputs.fichiers }}");
  });

  /** Joue le vrai script de validation dans un dossier jetable. */
  function validate(files: string, suite = "full") {
    const root = mkdtempSync(join(tmpdir(), "e2e-val-"));
    const temp = join(root, "tmp");
    mkdirSync(temp);
    mkdirSync(join(root, "e2e"));
    for (const f of ["a-b.spec.ts", "listes-langue.spec.ts"]) {
      writeFileSync(join(root, "e2e", f), "");
    }
    const run = spawnSync("bash", ["-c", validation], {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        RUNNER_TEMP: temp,
        FILES: files,
        SUITE: suite,
      } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    });
    const read = (n: string) => readFileSync(join(temp, n), "utf8");
    const result = {
      status: run.status,
      out: run.stdout,
      mode: read("e2e-mode.txt").trim(),
      main: read("e2e-main.txt"),
      langue: read("e2e-langue.txt"),
    };
    rmSync(root, { recursive: true, force: true });
    return result;
  }

  it("la répartition langue du workflow suit ACCOUNT_LOCALE_SPEC de playwright.config.ts", () => {
    const fromConfig = /ACCOUNT_LOCALE_SPEC =\s*\/\(([^)]+)\)\\\.spec/.exec(
      readFileSync(join(process.cwd(), "playwright.config.ts"), "utf8"),
    )?.[1];
    const fromWorkflow = /grep -Eq '\(([^)]+)\)\\\.spec/.exec(validation)?.[1];

    expect(fromConfig).toBeDefined();
    expect(fromWorkflow).toBe(fromConfig);
    // Même regex dans l'étape « Choisir les fichiers de la part ».
    const choose = e2e.slice(
      e2e.indexOf("- name: Choisir les fichiers de la part"),
    );
    expect(/grep -Eq '\(([^)]+)\)\\\.spec/.exec(choose)?.[1]).toBe(fromConfig);
  });

  it("vide : suite complète", () => {
    const r = validate("");

    expect(r.status).toBe(0);
    expect(r.mode).toBe("all");
  });

  it("accepte des fichiers existants, répartis entre la passe normale et la passe langue", () => {
    const r = validate(
      "e2e/a-b.spec.ts, e2e/listes-langue.spec.ts e2e/a-b.spec.ts",
    );

    expect(r.status).toBe(0);
    expect(r.mode).toBe("files");
    expect(r.main).toBe("e2e/a-b.spec.ts\n");
    expect(r.langue).toBe("e2e/listes-langue.spec.ts\n");
  });

  it.each([
    "e2e/../etc/passwd",
    "e2e/A.spec.ts",
    "/e2e/a-b.spec.ts",
    "e2e/a-b.spec.ts;id",
    "e2e/a-b.spec.ts$(id)",
    "e2e/sous/a-b.spec.ts",
    "--grep",
    "e2e/inconnu.spec.ts",
    ",,,",
    " , ",
  ])("refuse %s", (entry) => {
    const r = validate(entry);

    expect(r.status).toBe(1);
    expect(r.out).toContain("::error::");
  });

  it("refuse des fichiers hors suite full, et plus de 10 entrées", () => {
    expect(validate("e2e/a-b.spec.ts", "smoke").status).toBe(1);
    const many = Array.from({ length: 11 }, () => "e2e/a-b.spec.ts").join(" ");
    expect(validate(many).status).toBe(1);
  });
});
