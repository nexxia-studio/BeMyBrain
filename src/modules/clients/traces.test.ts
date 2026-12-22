import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Aucun nom de client ni de catégorie dans les traces (spec todo-pro, « Registre d'actions ») : une action
// qui échoue avec le nom repère ne le laisse ni dans l'issue renvoyée à l'écran, ni dans les journaux, ni
// dans l'enveloppe qui partirait chez Sentry. Chemin réel : Server Action → runWebAction ; seul le registre
// (runActionWithToken) est simulé pour lever l'erreur voulue. Sentry : le vrai client (entrée navigateur,
// comme sentry-client-envelope.test.ts) avec un transport factice, DSN en *.sentry.io, clé hexadécimale.
const MARK = "Zx9Repère";

const requireSessionWithToken = vi.hoisted(() => vi.fn());
const runActionWithToken = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({
  requireSessionWithToken,
  redirectIfRejectedToken: vi.fn(async () => {}),
}));
vi.mock("@/modules/actions/run", () => ({ runActionWithToken }));
vi.mock("@/lib/locale-cookie", () => ({ syncLocaleCookie: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@sentry/nextjs", async () => {
  const { createRequire: create } = await import("node:module");
  const { dirname: dir, join: joinPath } = await import("node:path");
  const req = create(import.meta.url);
  const sdk = req(
    joinPath(
      dir(req.resolve("@sentry/nextjs/package.json")),
      "build/cjs/index.client.js",
    ),
  ) as { captureException: (error: unknown, hint?: object) => string };
  return { captureException: sdk.captureException };
});

import { sentryOptions } from "@/lib/sentry-options";
import { createClient } from "@/app/(app)/settings/clients/actions";
import { runAppAction } from "@/app/(app)/tasks/actions";
import { saveCategory } from "@/app/(app)/settings/categories/actions";
import { ClientsError } from "@/modules/clients/errors";
import { TaskError } from "@/modules/tasks/errors";

type ClientSdk = {
  init: (options: object) => SentryClient | undefined;
  createTransport: (
    options: unknown,
    send: (request: {
      body: string | Uint8Array;
    }) => Promise<{ statusCode: number }>,
  ) => unknown;
};
type SentryClient = {
  flush: (timeout: number) => Promise<boolean>;
  close: (timeout: number) => Promise<boolean>;
};

const require = createRequire(import.meta.url);
const sdk = require(
  join(
    dirname(require.resolve("@sentry/nextjs/package.json")),
    "build/cjs/index.client.js",
  ),
) as ClientSdk;

const DSN = "https://clepublique@o1.ingest.de.sentry.io/42";

const SESSION = {
  userId: "dc42fa70-09a7-4038-a3bb-f61dda854910",
  workspaceId: "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b",
  workspaceName: "BeMyBrain",
};

let client: SentryClient | undefined;
let envelopes: string[];
let logged: unknown[][];

beforeEach(() => {
  vi.clearAllMocks();
  envelopes = [];
  logged = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const)
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  requireSessionWithToken.mockResolvedValue({
    session: SESSION,
    token: "eyJ.jwt.signe",
  });
  client = sdk.init({
    ...sentryOptions({ SENTRY_DSN: DSN, VERCEL_ENV: "preview" }),
    release: "test",
    transport: (options: unknown) =>
      sdk.createTransport(options, async ({ body }) => {
        envelopes.push(
          typeof body === "string" ? body : new TextDecoder().decode(body),
        );
        return { statusCode: 200 };
      }),
  });
});

afterEach(async () => {
  await client?.close(1000);
  client = undefined;
});

/** Erreur de Drizzle : le message porte la requête et ses paramètres, donc le nom. */
function drizzleFailure(): Error {
  const error = new Error(
    `Failed query: insert into "clients" ("name") values ($1) params: ${MARK}`,
  );
  (error as { cause?: unknown }).cause = Object.assign(
    new Error(`duplicate key value violates unique constraint`),
    { code: "XX000", detail: `Key (name)=(${MARK}) already exists.` },
  );
  return error;
}

/** Erreur brute du pilote : message générique, le nom est dans `detail`. */
function driverFailure(): Error {
  return Object.assign(new Error("some driver failure"), {
    code: "XX000",
    detail: `Key (name)=(${MARK}) already exists.`,
  });
}

async function everythingTraced(outcome: unknown): Promise<string> {
  await client?.flush(2000);
  return [
    JSON.stringify(outcome),
    inspect(logged, { depth: 8 }),
    envelopes.join("\n"),
  ].join("\n");
}

describe("aucun nom dans les traces", () => {
  it.each([
    ["Drizzle (requête et paramètres)", drizzleFailure],
    ["pilote (detail)", driverFailure],
  ])(
    "clients.create en panne, %s : le nom n'apparaît nulle part",
    async (_label, failure) => {
      runActionWithToken.mockRejectedValue(failure());

      const outcome = await createClient({ name: MARK, context: "Nexxia" });

      expect(outcome).toEqual({ ok: false });
      expect(logged.length).toBeGreaterThan(0);
      expect(envelopes.length + 1).toBeGreaterThan(0);
      expect(await everythingTraced(outcome)).not.toContain("Zx9");
    },
  );

  // Limite assumée : tasks.create et tasks.update ne sont pas dans REDUCED_ACTION (le titre d'une tâche
  // y est aussi saisi, et le détail d'une panne y reste utile). Une erreur brute du pilote sans requête
  // (driverFailure) y passerait telle quelle ; seule une erreur de forme « requête + paramètres » (Drizzle),
  // le cas réel, est réduite. Ce cas-ci verrouille ce qui est garanti.
  it("tasks.create en panne Drizzle avec client désigné par nom : le nom n'apparaît nulle part", async () => {
    runActionWithToken.mockRejectedValue(drizzleFailure());

    const outcome = await runAppAction("tasks.create", {
      title: "Tâche",
      client: MARK,
    });

    expect(outcome).toEqual({ ok: false });
    expect(await everythingTraced(outcome)).not.toContain("Zx9");
  });

  it("l'erreur est bien envoyée à Sentry, réduite à son étiquette et au nom de l'action", async () => {
    runActionWithToken.mockRejectedValue(driverFailure());

    await createClient({ name: MARK, context: "Nexxia" });
    await client?.flush(2000);

    const event = envelopes.find((body) => body.includes('"type":"event"'));
    expect(event).toBeDefined();
    expect(event).toContain("clients.create");
    expect(event).toContain("XX000");
  });

  it("tasks.saveCategory en panne : le nom n'apparaît nulle part", async () => {
    runActionWithToken.mockRejectedValue(driverFailure());

    const outcome = await saveCategory({ name: MARK, context: "Nexxia" });

    expect(outcome).toEqual({ ok: false });
    expect(await everythingTraced(outcome)).not.toContain("Zx9");
  });

  it("nom pris par un archivé : message, journaux et Sentry sans le nom, seul l'id est rendu", async () => {
    const id = "3c6d1f0e-8a2b-4c5d-9e7f-0a1b2c3d4e5f";
    runActionWithToken.mockRejectedValue(
      new ClientsError("client_name_taken", { archived: true, id }),
    );

    const outcome = await createClient({ name: MARK, context: "Nexxia" });

    expect(outcome).toEqual({
      ok: false,
      code: "client_name_taken",
      archived: true,
      id,
    });
    expect(await everythingTraced(outcome)).not.toContain("Zx9");
  });

  it("catégorie au nom déjà pris : message, journaux et Sentry sans le nom", async () => {
    runActionWithToken.mockRejectedValue(
      new TaskError("category_name_taken", { archived: false }),
    );

    const outcome = await saveCategory({ name: MARK, context: "Nexxia" });

    expect(outcome).toEqual({
      ok: false,
      code: "category_name_taken",
      archived: false,
    });
    expect(await everythingTraced(outcome)).not.toContain("Zx9");
  });
});
