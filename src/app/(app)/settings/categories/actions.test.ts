// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireSessionWithToken = vi.hoisted(() => vi.fn());
const runActionWithToken = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());

vi.mock("@/lib/session", () => ({
  requireSessionWithToken,
  redirectIfRejectedToken: vi.fn(async () => {}),
}));
vi.mock("@/modules/actions/run", () => ({ runActionWithToken }));
vi.mock("@/lib/locale-cookie", () => ({ syncLocaleCookie: vi.fn() }));
vi.mock("next/cache", () => ({ refresh }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import { ClientsError } from "@/modules/clients/errors";
import { TaskError } from "@/modules/tasks/errors";

import {
  archiveCategory,
  createStarterCategories,
  moveCategory,
  saveCategory,
  unarchiveCategory,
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
    result: {},
  }));
});

describe("Server Actions de Réglages > Catégories", () => {
  it.each([
    ["tasks.saveCategory", saveCategory],
    ["tasks.moveCategory", moveCategory],
    ["tasks.archiveCategory", archiveCategory],
    ["tasks.unarchiveCategory", unarchiveCategory],
    ["tasks.createStarterCategories", createStarterCategories],
  ] as const)(
    "%s : action du registre, session et origine app",
    async (name, run) => {
      const params = { id: ARCHIVED_ID };
      const outcome = await run(params);

      expect(runActionWithToken).toHaveBeenCalledWith(
        "eyJ.jwt.signe",
        SESSION.workspaceId,
        "app",
        name,
        params,
      );
      expect(outcome).toEqual({ ok: true, result: {} });
    },
  );

  it("nom pris par une archivée : code, archived et id, jamais le nom", async () => {
    runActionWithToken.mockRejectedValue(
      new TaskError("category_name_taken", {
        archived: true,
        id: ARCHIVED_ID,
      }),
    );

    const outcome = await saveCategory({
      name: "Zx9Repère",
      context: "Nexxia",
    });

    expect(outcome).toEqual({
      ok: false,
      code: "category_name_taken",
      archived: true,
      id: ARCHIVED_ID,
    });
    expect(JSON.stringify(outcome)).not.toContain("Zx9");
  });

  it("client_context_mismatch passe avec l'espace tasks.errors ; un code propre aux clients (name_too_long) est filtré", async () => {
    runActionWithToken.mockRejectedValueOnce(
      new TaskError("client_context_mismatch"),
    );
    expect(await saveCategory({ name: "x", context: "Nexxia" })).toEqual({
      ok: false,
      code: "client_context_mismatch",
    });

    runActionWithToken.mockRejectedValueOnce(new ClientsError("name_too_long"));
    expect(await saveCategory({ name: "x", context: "Nexxia" })).toEqual({
      ok: false,
    });
  });

  it("une panne : { ok: false } seul", async () => {
    runActionWithToken.mockRejectedValue(new Error("boom"));

    expect(await moveCategory({ id: ARCHIVED_ID, direction: "up" })).toEqual({
      ok: false,
    });
  });
});
