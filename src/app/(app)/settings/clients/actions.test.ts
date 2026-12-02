// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireSessionWithToken = vi.hoisted(() => vi.fn());
const runActionWithToken = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({
  requireSessionWithToken,
  redirectIfRejectedToken: vi.fn(async () => {}),
}));
vi.mock("@/modules/actions/run", () => ({ runActionWithToken }));
vi.mock("@/lib/locale-cookie", () => ({ syncLocaleCookie: vi.fn() }));
vi.mock("next/cache", () => ({ refresh }));
vi.mock("@sentry/nextjs", () => ({ captureException }));

import { ClientsError } from "@/modules/clients/errors";
import { TaskError } from "@/modules/tasks/errors";

import {
  archiveClient,
  createClient,
  unarchiveClient,
  updateClient,
} from "./actions";

const SESSION = {
  userId: "dc42fa70-09a7-4038-a3bb-f61dda854910",
  workspaceId: "0f9e8d7c-6b5a-4493-8271-605f4e3d2c1b",
  workspaceName: "BeMyBrain",
};
const ARCHIVED_ID = "3c6d1f0e-8a2b-4c5d-9e7f-0a1b2c3d4e5f";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  requireSessionWithToken.mockResolvedValue({
    session: SESSION,
    token: "eyJ.jwt.signe",
  });
  runActionWithToken.mockImplementation(async (_t, _w, _o, name: string) => ({
    name,
    access: "write",
    result: { id: ARCHIVED_ID },
  }));
});

describe("Server Actions de Réglages > Clients", () => {
  it.each([
    ["clients.create", createClient],
    ["clients.update", updateClient],
    ["clients.archive", archiveClient],
    ["clients.unarchive", unarchiveClient],
  ] as const)(
    "%s : action du registre, session et origine app",
    async (name, run) => {
      const params = { id: ARCHIVED_ID, origin: "assistant" };
      const outcome = await run(params);

      expect(runActionWithToken).toHaveBeenCalledWith(
        "eyJ.jwt.signe",
        SESSION.workspaceId,
        "app",
        name,
        params,
      );
      expect(outcome).toEqual({ ok: true, result: { id: ARCHIVED_ID } });
    },
  );

  it("nom pris par un archivé : code, archived et id, jamais le nom", async () => {
    runActionWithToken.mockRejectedValue(
      new ClientsError("client_name_taken", {
        archived: true,
        id: ARCHIVED_ID,
      }),
    );

    const outcome = await createClient({
      name: "Zx9Repère",
      context: "Nexxia",
    });

    expect(outcome).toEqual({
      ok: false,
      code: "client_name_taken",
      archived: true,
      id: ARCHIVED_ID,
    });
    expect(JSON.stringify(outcome)).not.toContain("Zx9");
  });

  it("nom pris par un client actif : archived false, pas d'id", async () => {
    runActionWithToken.mockRejectedValue(
      new ClientsError("client_name_taken", { archived: false }),
    );

    expect(await createClient({ name: "x", context: "Nexxia" })).toEqual({
      ok: false,
      code: "client_name_taken",
      archived: false,
    });
  });

  it("client_context_mismatch de ClientsError passe (espace de traduction clients.errors)", async () => {
    runActionWithToken.mockRejectedValue(
      new ClientsError("client_context_mismatch"),
    );

    expect(await updateClient({ id: ARCHIVED_ID, name: "x" })).toEqual({
      ok: false,
      code: "client_context_mismatch",
    });
  });

  it("un code propre aux tâches (client_archived) n'est pas un code d'écran clients", async () => {
    runActionWithToken.mockRejectedValue(new TaskError("client_archived"));

    expect(await updateClient({ id: ARCHIVED_ID, name: "x" })).toEqual({
      ok: false,
    });
  });

  it("une erreur sans code traduit ou une panne : { ok: false } seul", async () => {
    runActionWithToken.mockRejectedValue(new Error("boom"));

    expect(await archiveClient({ id: ARCHIVED_ID })).toEqual({ ok: false });
  });
});
