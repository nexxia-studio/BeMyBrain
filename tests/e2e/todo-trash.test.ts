// @vitest-environment node
import type { Page } from "@playwright/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  findActiveTasks,
  trashAll,
  withE2eAccount,
} from "../../e2e/task-cleanup";
import { sweepTasks, trashTasks } from "../../e2e/todo";

// Branchement des aides de la to-do sur le ménage en base (BRAIN-125). Le ménage lui-même est simulé ici
// (voir task-cleanup*.test.ts).

vi.mock("../../e2e/task-cleanup", () => ({
  withE2eAccount: vi.fn(),
  trashAll: vi.fn(),
  findActiveTasks: vi.fn(),
}));

const page = {} as Page;
const tx = {} as never;
const WORKSPACE = "workspace-e2e";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(withE2eAccount).mockImplementation((_, fn) => fn(tx, WORKSPACE));
  vi.mocked(trashAll).mockResolvedValue({ failed: [] });
  vi.mocked(findActiveTasks).mockResolvedValue([]);
});

async function refusal(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error("Aucune erreur.");
}

describe("trashTasks", () => {
  it("n'ouvre ni session ni connexion pour une liste vide", async () => {
    await trashTasks(page, []);

    expect(withE2eAccount).not.toHaveBeenCalled();
  });

  it("met tout le lot à la corbeille en une seule connexion", async () => {
    await trashTasks(page, ["a", "b"]);

    expect(withE2eAccount).toHaveBeenCalledOnce();
    expect(trashAll).toHaveBeenCalledExactlyOnceWith(WORKSPACE, ["a", "b"], tx);
  });

  it("liste les tâches qui restent, avec la cause", async () => {
    const cause = new Error("refus");
    vi.mocked(trashAll).mockResolvedValue({ failed: ["b", "c"], cause });

    const error = await refusal(trashTasks(page, ["a", "b", "c"]));

    expect(error.message).toBe("Tâches non mises à la corbeille : b, c");
    expect(error.cause).toBe(cause);
  });

  it("liste toutes les tâches, une seule fois chacune, si le lot entier échoue", async () => {
    const cause = new Error("Jeton refusé");
    vi.mocked(withE2eAccount).mockRejectedValue(cause);

    const error = await refusal(trashTasks(page, ["a", "b", "a"]));

    expect(error.message).toBe("Tâches non mises à la corbeille : a, b");
    expect(error.cause).toBe(cause);
  });
});

describe("sweepTasks", () => {
  it("cherche par préfixe et marque, met à la corbeille dans la même transaction et renvoie le nombre", async () => {
    vi.mocked(findActiveTasks).mockResolvedValue(["a", "b"]);

    const found = await sweepTasks(page, "KBe2e", "marque-");

    expect(found).toBe(2);
    expect(withE2eAccount).toHaveBeenCalledOnce();
    expect(findActiveTasks).toHaveBeenCalledExactlyOnceWith(
      WORKSPACE,
      { prefix: "KBe2e", contains: "marque-" },
      tx,
    );
    expect(trashAll).toHaveBeenCalledExactlyOnceWith(WORKSPACE, ["a", "b"], tx);
  });

  it("cherche sans marque par défaut", async () => {
    const found = await sweepTasks(page, "KBe2e");

    expect(found).toBe(0);
    expect(findActiveTasks).toHaveBeenCalledWith(
      WORKSPACE,
      { prefix: "KBe2e", contains: "" },
      tx,
    );
  });

  it("lève en listant les restes", async () => {
    vi.mocked(findActiveTasks).mockResolvedValue(["a", "b"]);
    vi.mocked(trashAll).mockResolvedValue({ failed: ["b"] });

    const error = await refusal(sweepTasks(page, "KBe2e"));

    expect(error.message).toBe("Tâches non mises à la corbeille : b");
  });

  it("liste les tâches trouvées si la transaction échoue après la recherche", async () => {
    const cause = new Error("COMMIT perdu");
    vi.mocked(findActiveTasks).mockResolvedValue(["a"]);
    vi.mocked(withE2eAccount).mockImplementation(async (_, fn) => {
      await fn(tx, WORKSPACE);
      throw cause;
    });

    const error = await refusal(sweepTasks(page, "KBe2e"));

    expect(error.message).toBe("Tâches non mises à la corbeille : a");
    expect(error.cause).toBe(cause);
  });

  it("rend l'erreur telle quelle si rien n'a pu être cherché", async () => {
    const cause = new Error("Jeton refusé");
    vi.mocked(withE2eAccount).mockRejectedValue(cause);

    const error = await refusal(sweepTasks(page, "KBe2e"));

    expect(error).toBe(cause);
  });
});
