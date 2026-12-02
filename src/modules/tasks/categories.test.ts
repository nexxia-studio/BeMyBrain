// @vitest-environment node
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createTestUserDb } from "../../../tests/factories/as-user";
import {
  deleteClientsFixture,
  deleteTasksOfFixture,
  insertProContext,
} from "../../../tests/factories/clients";
import {
  createOwnerPool,
  deleteCoreFixture,
  insertCoreFixture,
  newCoreFixture,
} from "../../../tests/factories/core";
import { errorTag } from "../../../tests/factories/error-tag";

// Délai propre aux tests base de ce fichier (la base éphémère de la CI est environ cinq fois plus lente).
vi.setConfig({ testTimeout: 20_000 });

const ownerUrl = process.env.DATABASE_TEST_URL;
const backendUrl = process.env.DATABASE_TEST_AUTHENTICATED_URL;
if (!ownerUrl || !backendUrl) {
  throw new Error(
    "DATABASE_TEST_URL et DATABASE_TEST_AUTHENTICATED_URL requises (branche Neon test). Voir .env.example.",
  );
}

const owner = createOwnerPool(ownerUrl);
const db = createTestUserDb(backendUrl);
const f = newCoreFixture();
// Espaces Pro du workspace A (le contexte de la fixture, côté A, est Privé).
let nexxia = "";
let trustup = "";
let other = "";

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => errorTag(e),
  );

beforeAll(async () => {
  await insertCoreFixture(owner, f);
  nexxia = await insertProContext(owner, f.workspaceA, "Nexxia");
  trustup = await insertProContext(owner, f.workspaceA, "TrustUp");
  other = await insertProContext(owner, f.workspaceA, `Autre-${f.run}`);
});

beforeEach(async () => {
  await deleteTasksOfFixture(owner, f);
  await deleteClientsFixture(owner, f);
});

afterAll(async () => {
  try {
    await deleteTasksOfFixture(owner, f);
    await deleteClientsFixture(owner, f);
    await deleteCoreFixture(owner, f);
  } finally {
    await Promise.all([owner.end(), db.end()]);
  }
});

import {
  archiveTaskCategory,
  moveTaskCategory,
  saveTaskCategory,
  unarchiveTaskCategory,
} from "./categories";
import { TaskError } from "./errors";
import { listTaskCategories } from "./queries";
import { createStarterCategories } from "./starter-categories";

const create = (contextId: string, name: string) =>
  db.asUser(f.userA, (tx) =>
    saveTaskCategory(f.workspaceA, { contextId, name }, tx),
  );
const names = (contextId: string, includeArchived = false) =>
  db
    .asUser(f.userA, (tx) =>
      listTaskCategories(f.workspaceA, { contextId, includeArchived }, tx),
    )
    .then((rows) => rows.map((c) => c.name));

describe("saveTaskCategory : création", () => {
  it("crée en fin de liste, nom nettoyé, positions 0, 1, 2", async () => {
    await create(other, "  SEO ");
    await create(other, "Support");
    const third = await create(other, "Admin   système");

    expect(third).toMatchObject({
      name: "Admin système",
      contextId: other,
      position: 2,
      archived: false,
    });
    expect(await names(other)).toEqual(["SEO", "Support", "Admin système"]);
  });

  it("SEO dans deux espaces : permis ; deux SEO dans le même : category_name_taken", async () => {
    await create(nexxia, "SEO");
    await create(trustup, "SEO");

    expect(await codeOf(create(nexxia, "seo"))).toBe("category_name_taken");
  });

  it("refuse un nom vide, trop long, un champ inconnu", async () => {
    expect(await codeOf(create(other, "   "))).toBe("invalid_params");
    expect(await codeOf(create(other, "x".repeat(41)))).toBe(
      "category_name_too_long",
    );
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          saveTaskCategory(
            f.workspaceA,
            {
              contextId: other,
              name: "Zed",
              workspaceId: f.workspaceB,
            } as never,
            tx,
          ),
        ),
      ),
    ).toBe("invalid_params");
  });

  it("espace Privé : category_private_context ; espace d'un autre workspace : context_not_found", async () => {
    expect(await codeOf(create(f.contextA, "Zed"))).toBe(
      "category_private_context",
    );
    expect(await codeOf(create(f.contextB, "Zed"))).toBe("context_not_found");
  });

  it("sans espace ni id : invalid_params", async () => {
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          saveTaskCategory(f.workspaceA, { name: "Zed" }, tx),
        ),
      ),
    ).toBe("invalid_params");
  });
});

describe("saveTaskCategory : nom pris et renommage", () => {
  it("nom d'une archivée : category_name_taken avec archived et id, jamais le nom", async () => {
    const archived = await create(other, "Support");
    await db.asUser(f.userA, (tx) =>
      archiveTaskCategory(f.workspaceA, archived.id, tx),
    );

    const error = await create(other, "support").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TaskError);
    expect(error).toMatchObject({
      code: "category_name_taken",
      archived: true,
      id: archived.id,
    });
    expect((error as Error).message).not.toMatch(/support/i);
  });

  it("nom d'une active : archived false, sans id", async () => {
    await create(other, "Support");

    const error = await create(other, "Support").catch((e: unknown) => e);

    expect(error).toMatchObject({
      code: "category_name_taken",
      archived: false,
    });
    expect((error as TaskError).id).toBeUndefined();
  });

  it("renomme ; même nom à la casse près permis ; nom d'une autre refusé", async () => {
    const seo = await create(other, "SEO");
    await create(other, "Support");

    const renamed = await db.asUser(f.userA, (tx) =>
      saveTaskCategory(f.workspaceA, { id: seo.id, name: "Seo" }, tx),
    );
    const taken = await codeOf(
      db.asUser(f.userA, (tx) =>
        saveTaskCategory(f.workspaceA, { id: seo.id, name: "SUPPORT" }, tx),
      ),
    );

    expect(renamed).toMatchObject({ id: seo.id, name: "Seo", position: 0 });
    expect(taken).toBe("category_name_taken");
  });

  it("renommer une catégorie inconnue : category_not_found ; id avec contextId : invalid_params", async () => {
    const seo = await create(other, "SEO");

    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          saveTaskCategory(
            f.workspaceA,
            { id: "00000000-0000-4000-8000-000000000000", name: "Zed" },
            tx,
          ),
        ),
      ),
    ).toBe("category_not_found");
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          saveTaskCategory(
            f.workspaceA,
            { id: seo.id, contextId: other, name: "Zed" },
            tx,
          ),
        ),
      ),
    ).toBe("invalid_params");
  });
});

describe("moveTaskCategory", () => {
  it("Monter la première : sans effet", async () => {
    const first = await create(other, "SEO");
    await create(other, "Support");

    const result = await db.asUser(f.userA, (tx) =>
      moveTaskCategory(f.workspaceA, { id: first.id, direction: "up" }, tx),
    );

    expect(result.position).toBe(0);
    expect(await names(other)).toEqual(["SEO", "Support"]);
  });

  it("Descendre la dernière : sans effet", async () => {
    await create(other, "SEO");
    const last = await create(other, "Support");

    await db.asUser(f.userA, (tx) =>
      moveTaskCategory(f.workspaceA, { id: last.id, direction: "down" }, tx),
    );

    expect(await names(other)).toEqual(["SEO", "Support"]);
  });

  it("échange les positions avec la voisine, vers le haut puis vers le bas", async () => {
    await create(other, "SEO");
    const support = await create(other, "Support");
    await create(other, "Admin");

    await db.asUser(f.userA, (tx) =>
      moveTaskCategory(f.workspaceA, { id: support.id, direction: "up" }, tx),
    );
    expect(await names(other)).toEqual(["Support", "SEO", "Admin"]);

    await db.asUser(f.userA, (tx) =>
      moveTaskCategory(f.workspaceA, { id: support.id, direction: "down" }, tx),
    );
    expect(await names(other)).toEqual(["SEO", "Support", "Admin"]);
  });

  it("saute une archivée : la voisine est la précédente active", async () => {
    await create(other, "SEO");
    const middle = await create(other, "Support");
    const last = await create(other, "Admin");
    await db.asUser(f.userA, (tx) =>
      archiveTaskCategory(f.workspaceA, middle.id, tx),
    );

    await db.asUser(f.userA, (tx) =>
      moveTaskCategory(f.workspaceA, { id: last.id, direction: "up" }, tx),
    );

    expect(await names(other)).toEqual(["Admin", "SEO"]);
  });

  it("deux déplacements simultanés : les deux réussissent, ordre [B, C, A] ou [A, B, C]", async () => {
    await create(other, "A");
    const b = await create(other, "B");
    const c = await create(other, "C");

    const results = await Promise.all([
      codeOf(
        db.asUser(f.userA, (tx) =>
          moveTaskCategory(f.workspaceA, { id: b.id, direction: "up" }, tx),
        ),
      ),
      codeOf(
        db.asUser(f.userA, (tx) =>
          moveTaskCategory(f.workspaceA, { id: c.id, direction: "up" }, tx),
        ),
      ),
    ]);

    expect(results).toEqual(["ok", "ok"]);
    const order = (await names(other)).join("");
    expect(["BCA", "ABC"]).toContain(order);
    const { rows } = await owner.query<{ position: number }>(
      "select position from task_categories where workspace_id = $1 and context_id = $2 order by position",
      [f.workspaceA, other],
    );
    expect(rows.map((r) => r.position)).toEqual([0, 1, 2]);
  });

  it("sans espace, la liste ne rend que les catégories des espaces pro", async () => {
    await create(other, "SEO");
    await owner.query(
      "insert into task_categories (workspace_id, context_id, name, position) values ($1, $2, 'Privée', 0)",
      [f.workspaceA, f.contextA],
    );

    const all = await db.asUser(f.userA, (tx) =>
      listTaskCategories(f.workspaceA, {}, tx),
    );

    expect(all.map((c) => c.name)).toEqual(["SEO"]);
  });

  it("catégorie inconnue : category_not_found", async () => {
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          moveTaskCategory(
            f.workspaceA,
            { id: "00000000-0000-4000-8000-000000000000", direction: "up" },
            tx,
          ),
        ),
      ),
    ).toBe("category_not_found");
  });
});

describe("archiveTaskCategory et unarchiveTaskCategory", () => {
  it("archive : sortie de la liste, présente avec includeArchived ; désarchive : de retour à sa place", async () => {
    await create(other, "SEO");
    const support = await create(other, "Support");
    await create(other, "Admin");

    const archived = await db.asUser(f.userA, (tx) =>
      archiveTaskCategory(f.workspaceA, support.id, tx),
    );
    expect(archived.archived).toBe(true);
    expect(await names(other)).toEqual(["SEO", "Admin"]);
    expect(await names(other, true)).toEqual(["SEO", "Support", "Admin"]);

    const back = await db.asUser(f.userA, (tx) =>
      unarchiveTaskCategory(f.workspaceA, support.id, tx),
    );
    expect(back.archived).toBe(false);
    expect(await names(other)).toEqual(["SEO", "Support", "Admin"]);
  });

  it("archiver deux fois : sans erreur ; inconnue : category_not_found", async () => {
    const seo = await create(other, "SEO");

    await db.asUser(f.userA, (tx) =>
      archiveTaskCategory(f.workspaceA, seo.id, tx),
    );
    const again = await db.asUser(f.userA, (tx) =>
      archiveTaskCategory(f.workspaceA, seo.id, tx),
    );

    expect(again.archived).toBe(true);
    expect(
      await codeOf(
        db.asUser(f.userA, (tx) =>
          unarchiveTaskCategory(
            f.workspaceA,
            "00000000-0000-4000-8000-000000000000",
            tx,
          ),
        ),
      ),
    ).toBe("category_not_found");
  });
});

describe("createStarterCategories", () => {
  const starter = (contextId: string) =>
    db.asUser(f.userA, (tx) =>
      createStarterCategories(f.workspaceA, contextId, tx),
    );

  it("Nexxia vide : SEO, Modifs site, Développement, Support, Admin dans l'ordre", async () => {
    const created = await starter(nexxia);

    expect(created.map((c) => c.name)).toEqual([
      "SEO",
      "Modifs site",
      "Développement",
      "Support",
      "Admin",
    ]);
    expect(await names(nexxia)).toEqual([
      "SEO",
      "Modifs site",
      "Développement",
      "Support",
      "Admin",
    ]);
  });

  it("TrustUp (casse et accents ignorés) : ses trois catégories", async () => {
    await starter(trustup);

    expect(await names(trustup)).toEqual([
      "Modifs post-prod",
      "Process et automatisation",
      "Ticketing",
    ]);
  });

  it("second appel : rien", async () => {
    await starter(nexxia);

    const again = await starter(nexxia);

    expect(again).toEqual([]);
    expect(await names(nexxia)).toHaveLength(5);
  });

  it("catégorie renommée puis appel : rien (elle ne revient pas)", async () => {
    await starter(nexxia);
    const [seo] = await db.asUser(f.userA, (tx) =>
      listTaskCategories(f.workspaceA, { contextId: nexxia }, tx),
    );
    await db.asUser(f.userA, (tx) =>
      saveTaskCategory(
        f.workspaceA,
        { id: seo!.id, name: "Référencement" },
        tx,
      ),
    );

    await starter(nexxia);

    expect(await names(nexxia)).toEqual([
      "Référencement",
      "Modifs site",
      "Développement",
      "Support",
      "Admin",
    ]);
  });

  it("une seule catégorie archivée suffit : rien n'est créé", async () => {
    const mine = await create(nexxia, "Mienne");
    await db.asUser(f.userA, (tx) =>
      archiveTaskCategory(f.workspaceA, mine.id, tx),
    );

    const created = await starter(nexxia);

    expect(created).toEqual([]);
    expect(await names(nexxia, true)).toEqual(["Mienne"]);
  });

  it("espace pro « Autre » : no_starter_categories ; espace Privé : category_private_context ; inconnu : context_not_found", async () => {
    expect(await codeOf(starter(other))).toBe("no_starter_categories");
    expect(await codeOf(starter(f.contextA))).toBe("category_private_context");
    expect(await codeOf(starter(f.contextB))).toBe("context_not_found");
  });

  it("espace pro nommé « Constructor » : no_starter_categories, pas de plantage", async () => {
    const odd = await insertProContext(owner, f.workspaceA, "Constructor");

    expect(await codeOf(starter(odd))).toBe("no_starter_categories");
  });
});
