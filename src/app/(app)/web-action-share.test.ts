// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const runActionWithToken = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({ redirectIfRejectedToken: vi.fn() }));
vi.mock("@/modules/actions/run", () => ({ runActionWithToken }));
vi.mock("@/lib/locale-cookie", () => ({ syncLocaleCookie: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException }));
// Signal temps réel : testé à part (web-action-signal.test.ts), neutralisé ici.
vi.mock("@/modules/shopping/write-signal", () => ({
  channelBeforeWrite: vi.fn(async () => null),
  signalAfterWrite: vi.fn(async () => {}),
}));

import { ActionError } from "@/modules/actions/errors";

import { runWebAction } from "./web-action";

const WORKSPACE = "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b";
const SECRET = "jeton-de-partage-en-clair";
const NAMES = [
  "shopping.createShareLink",
  "shopping.regenerateShareLink",
  "shopping.revealShareLink",
];

function everythingLogged(): string {
  const spies = [console.log, console.info, console.warn, console.error];
  // JSON.stringify rend une Error en {} : on y met message, cause et propriétés pour que la fuite se voie.
  const show = (_key: string, value: unknown): unknown =>
    value instanceof Error
      ? {
          ...value,
          name: value.name,
          message: value.message,
          cause: value.cause,
        }
      : value;
  return JSON.stringify(
    [
      ...spies.flatMap((spy) => vi.mocked(spy).mock.calls),
      ...captureException.mock.calls,
    ],
    show,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const level of ["log", "info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation(() => {});
});

describe("runWebAction : résultat d'une action de partage", () => {
  it("rend le jeton à l'écran sans le journaliser ni l'envoyer à Sentry", async () => {
    for (const name of NAMES) {
      runActionWithToken.mockResolvedValue({
        name,
        access: "write",
        result: { token: SECRET },
      });

      const outcome = await runWebAction("jwt", WORKSPACE, "app", name, {});

      expect(outcome).toEqual({ ok: true, result: { token: SECRET } });
    }
    expect(everythingLogged()).not.toContain(SECRET);
  });

  it("un refus ou une panne après un résultat de partage ne journalise pas le jeton", async () => {
    runActionWithToken.mockRejectedValueOnce(new ActionError("invalid_params"));
    runActionWithToken.mockRejectedValueOnce(new Error("panne"));

    await runWebAction("jwt", WORKSPACE, "app", NAMES[0], { token: SECRET });
    await runWebAction("jwt", WORKSPACE, "app", NAMES[0], { token: SECRET });

    expect(everythingLogged()).not.toContain(SECRET);
  });

  it("une erreur du pilote portant hash et chiffré dans son message n'est journalisée ni envoyée à Sentry telle quelle", async () => {
    const HASH = "a1b2c3hash-secret";
    const CIPHER = "v1.chiffre-secret";
    const driverError = (): Error =>
      Object.assign(
        new Error(
          `Failed query: insert into share_links (token_hash, token_ciphertext) values ($1, $2)\nparams: ${HASH},${CIPHER}`,
        ),
        { cause: Object.assign(new Error(`dup ${HASH}`), { code: "23505" }) },
      );
    for (const name of [
      ...NAMES,
      "shopping.getShareStatus",
      "shopping.addItem",
    ]) {
      runActionWithToken.mockRejectedValueOnce(driverError());

      const outcome = await runWebAction("jwt", WORKSPACE, "app", name, {});

      expect(outcome).toEqual({ ok: false });
    }
    const logged = everythingLogged();
    expect(logged).not.toContain(HASH);
    expect(logged).not.toContain(CIPHER);
    expect(logged).toContain("23505");
    expect(logged).toContain("shopping.createShareLink");
  });
});
