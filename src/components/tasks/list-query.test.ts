import { describe, expect, it, vi } from "vitest";

import {
  listQuery,
  listQueryWith,
  NONE_FILTER,
  readFilters,
} from "./list-query";

describe("listQuery", () => {
  it("terminées affichées : ?completed=1 gardé", () => {
    expect(listQuery({ completed: "1" })).toBe("?completed=1");
  });

  it("sans interrupteur ou valeur inattendue : rien", () => {
    expect(listQuery({})).toBe("");
    expect(listQuery({ completed: ["1", "1"] })).toBe("");
    expect(listQuery({ completed: "0", autre: "x" })).toBe("");
  });

  it("« Tout voir » du tableau : ?done=all et ?canceled=all gardés, dans un ordre fixe", () => {
    expect(listQuery({ done: "all" })).toBe("?done=all");
    expect(listQuery({ canceled: "all", done: "all", completed: "1" })).toBe(
      "?completed=1&done=all&canceled=all",
    );
  });

  it("« Tout voir » : toute autre valeur est ignorée", () => {
    expect(listQuery({ done: "1", canceled: ["all", "all"] })).toBe("");
  });
});

describe("listQueryWith", () => {
  it("pose un paramètre en gardant les autres", () => {
    expect(listQueryWith({ done: "all" }, "canceled", "all")).toBe(
      "?done=all&canceled=all",
    );
  });

  it("retire un paramètre en gardant les autres ; plus rien : chaîne vide", () => {
    expect(listQueryWith({ done: "all", canceled: "all" }, "done", null)).toBe(
      "?canceled=all",
    );
    expect(listQueryWith({ done: "all" }, "done", null)).toBe("");
  });
});

const GEMOLOGY = "6f1c2b9e-3a4d-4e5f-8a7b-1c2d3e4f5a6b";
const SEO = "1b2c3d4e-5f60-4a71-8b92-a3b4c5d6e7f8";
const NEXXIA_SPACE = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
const TRUSTUP_SPACE = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

const refs = {
  clients: [{ id: GEMOLOGY, contextId: NEXXIA_SPACE }],
  categories: [{ id: SEO, contextId: NEXXIA_SPACE }],
};

describe("filtres client et catégorie dans l'adresse", () => {
  it("adresse → filtres, cookies non touchés", () => {
    const cookie = vi.spyOn(document, "cookie", "get");
    const setCookie = vi.spyOn(document, "cookie", "set");
    const filters = readFilters(
      { client: GEMOLOGY, category: SEO },
      { ...refs, contextId: null },
    );
    expect(filters).toEqual({ client: GEMOLOGY, category: SEO });
    expect(listQuery({ client: GEMOLOGY, category: SEO })).toBe(
      `?client=${GEMOLOGY}&category=${SEO}`,
    );
    expect(cookie).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
    cookie.mockRestore();
    setCookie.mockRestore();
  });

  it("id inconnu, mal formé ou en double → aucun filtre", () => {
    const unknown = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    expect(
      readFilters(
        { client: unknown, category: "pas-un-uuid" },
        { ...refs, contextId: null },
      ),
    ).toEqual({ client: null, category: null });
    expect(
      readFilters(
        { client: [GEMOLOGY, GEMOLOGY] },
        { ...refs, contextId: null },
      ),
    ).toEqual({ client: null, category: null });
    expect(listQuery({ client: "pas-un-uuid", category: [SEO, SEO] })).toBe("");
  });

  it("« none » : sans client, sans catégorie", () => {
    expect(
      readFilters(
        { client: NONE_FILTER, category: NONE_FILTER },
        { ...refs, contextId: null },
      ),
    ).toEqual({ client: NONE_FILTER, category: NONE_FILTER });
    expect(listQuery({ client: "none" })).toBe("?client=none");
  });

  it("incompatible avec l'espace filtré → ignoré ; compatible → gardé", () => {
    expect(
      readFilters(
        { client: GEMOLOGY, category: SEO },
        { ...refs, contextId: TRUSTUP_SPACE },
      ),
    ).toEqual({ client: null, category: null });
    expect(
      readFilters(
        { client: GEMOLOGY, category: SEO },
        { ...refs, contextId: NEXXIA_SPACE },
      ),
    ).toEqual({ client: GEMOLOGY, category: SEO });
  });

  it("l'identifiant en majuscules est reconnu", () => {
    expect(
      readFilters(
        { client: GEMOLOGY.toUpperCase() },
        { ...refs, contextId: null },
      ).client,
    ).toBe(GEMOLOGY);
  });

  it("listQueryWith pose et retire client et catégorie en gardant le reste", () => {
    expect(
      listQueryWith({ completed: "1", category: SEO }, "client", GEMOLOGY),
    ).toBe(`?completed=1&client=${GEMOLOGY}&category=${SEO}`);
    expect(listQueryWith({ client: GEMOLOGY }, "client", null)).toBe("");
  });
});
