// @vitest-environment node
import { describe, expect, it } from "vitest";

import { TaskError } from "./errors";
import { withRefErrors } from "./mutations";

// withRefErrors sur de fausses erreurs du pilote (aucune base) : code et contrainte sur l'erreur ou sur sa cause.

const refused = (code: string, constraint: string, wrapped: boolean) => {
  const driver = { code, constraint };
  return wrapped ? { cause: driver } : driver;
};

async function caught(error: unknown): Promise<unknown> {
  try {
    await withRefErrors(() => Promise.reject(error));
  } catch (e) {
    return e;
  }
  return undefined;
}

describe("withRefErrors", () => {
  it.each([
    ["23503", "tasks_category_fk", "category_context_mismatch"],
    ["23514", "tasks_category_context_check", "category_context_mismatch"],
    ["23503", "tasks_client_fk", "client_context_mismatch"],
    ["23514", "tasks_client_context_check", "client_context_mismatch"],
  ])("traduit %s sur %s en %s", async (code, constraint, expected) => {
    for (const wrapped of [false, true]) {
      const error = await caught(refused(code, constraint, wrapped));

      expect(error).toBeInstanceOf(TaskError);
      expect((error as TaskError).code).toBe(expected);
    }
  });

  it("ne met pas le nom de la contrainte dans le message de la TaskError", async () => {
    const error = (await caught(
      refused("23503", "tasks_client_fk", true),
    )) as TaskError;

    expect(error.message).not.toContain("tasks_client_fk");
    expect(error.message).not.toMatch(/tasks_/);
  });

  it("relance telle quelle une autre contrainte (tasks_parent_fk)", async () => {
    const original = refused("23503", "tasks_parent_fk", true);

    expect(await caught(original)).toBe(original);
  });

  it("relance telle quelle un 23514 de tasks_status_category_check (nom qui contient « category »)", async () => {
    const original = refused("23514", "tasks_status_category_check", true);

    expect(await caught(original)).toBe(original);
  });

  it("relance telle quelle une erreur d'un autre code, même sur une contrainte de client", async () => {
    const original = refused("23505", "tasks_client_fk", false);

    expect(await caught(original)).toBe(original);
  });

  it("rend la valeur quand rien n'échoue", async () => {
    expect(await withRefErrors(() => Promise.resolve(7))).toBe(7);
  });
});
