import { describe, expect, it } from "vitest";

import {
  afterAdd,
  type CategoryOption,
  type ClientOption,
  type Draft,
  effectiveSpaceId,
  withCategory,
  withClient,
  withContext,
} from "./quick-add-refs";

const NEXXIA = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
const TRUSTUP = "6f1c2b9e-3a4d-4e5f-8a7b-1c2d3e4f5a6b";

const GEMOLOGY: ClientOption = {
  id: "c1",
  name: "Gemology",
  contextId: NEXXIA,
  context: "Nexxia",
  parentId: null,
  parentName: null,
};
const SEO_TRUSTUP: CategoryOption = {
  id: "k1",
  name: "SEO",
  contextId: TRUSTUP,
  context: "Trustup",
};
const SEO_NEXXIA: CategoryOption = {
  id: "k2",
  name: "SEO",
  contextId: NEXXIA,
  context: "Nexxia",
};

const PRIVATE: Draft = {
  side: "private",
  contextId: null,
  client: null,
  category: null,
};

describe("règles de compatibilité de l'ajout rapide", () => {
  it("un client côté Privé passe la tâche en Pro, dans son espace, avec un message", () => {
    const { draft, notices } = withClient(PRIVATE, GEMOLOGY);
    expect(draft).toMatchObject({
      side: "pro",
      contextId: NEXXIA,
      client: GEMOLOGY,
    });
    expect(notices).toEqual([{ kind: "proSpace", space: "Nexxia" }]);
  });

  it("aucun message quand le côté et l'espace sont déjà ceux du client", () => {
    const pro: Draft = { ...PRIVATE, side: "pro", contextId: NEXXIA };
    expect(withClient(pro, GEMOLOGY).notices).toEqual([]);
  });

  it("catégorie Trustup puis client Nexxia : catégorie retirée, avec message", () => {
    const first = withCategory(PRIVATE, SEO_TRUSTUP).draft;
    expect(first).toMatchObject({ side: "pro", contextId: TRUSTUP });
    const { draft, notices } = withClient(first, GEMOLOGY);
    expect(draft.category).toBeNull();
    expect(draft.contextId).toBe(NEXXIA);
    expect(notices).toContainEqual({
      kind: "categoryRemoved",
      space: "Trustup",
    });
  });

  it("une catégorie sans espace fixé fixe l'espace de la catégorie", () => {
    const { draft, notices } = withCategory(PRIVATE, SEO_NEXXIA);
    expect(draft).toMatchObject({ side: "pro", contextId: NEXXIA });
    expect(notices).toEqual([{ kind: "proSpace", space: "Nexxia" }]);
  });

  it("côté Privé avec un espace privé fixé : la catégorie passe la tâche en Pro, dans son espace", () => {
    const home = "11111111-1111-4111-8111-111111111111";
    const withHome: Draft = { ...PRIVATE, contextId: home };
    const { draft, notices } = withCategory(withHome, SEO_NEXXIA);
    expect(draft).toMatchObject({
      side: "pro",
      contextId: NEXXIA,
      category: SEO_NEXXIA,
    });
    expect(notices).toEqual([{ kind: "proSpace", space: "Nexxia" }]);
  });

  it("côté Pro dans un autre espace : espace changé, client d'un autre espace retiré", () => {
    const draft: Draft = {
      side: "pro",
      contextId: TRUSTUP,
      client: { ...GEMOLOGY, contextId: TRUSTUP, context: "Trustup" },
      category: null,
    };
    const change = withCategory(draft, SEO_NEXXIA);
    expect(change.draft).toMatchObject({ contextId: NEXXIA, client: null });
    expect(change.notices[0]).toEqual({ kind: "proSpace", space: "Nexxia" });
  });

  it("changer d'espace à la main retire le client et la catégorie d'un autre espace", () => {
    const draft: Draft = {
      side: "pro",
      contextId: NEXXIA,
      client: GEMOLOGY,
      category: SEO_NEXXIA,
    };
    const change = withContext(draft, TRUSTUP);
    expect(change.draft).toMatchObject({
      contextId: TRUSTUP,
      client: null,
      category: null,
    });
    expect(change.notices).toEqual([
      { kind: "clientRemoved", space: "Nexxia" },
      { kind: "categoryRemoved", space: "Nexxia" },
    ]);
  });

  it("« Aucun » espace ne retire rien", () => {
    const draft: Draft = { ...PRIVATE, side: "pro", contextId: NEXXIA };
    const change = withContext({ ...draft, client: GEMOLOGY }, null);
    expect(change.draft.client).toEqual(GEMOLOGY);
    expect(effectiveSpaceId(change.draft)).toBe(NEXXIA);
  });

  it("après un ajout : client et espace gardés, catégorie vidée", () => {
    const draft: Draft = {
      side: "pro",
      contextId: NEXXIA,
      client: GEMOLOGY,
      category: SEO_NEXXIA,
    };
    expect(afterAdd(draft)).toEqual({ ...draft, category: null });
  });
});
