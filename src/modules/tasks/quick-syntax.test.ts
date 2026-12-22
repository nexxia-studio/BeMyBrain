import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  carryDisarmed,
  disarm,
  MENU_MAX_ROWS,
  parseQuickInput,
  type QuickCandidate,
  type QuickToken,
  removeToken,
  resolveQuickInput,
  resolveToken,
} from "./quick-syntax";

const NEXXIA = "ctx-nexxia";
const TRUSTUP = "ctx-trustup";

const client = (
  id: string,
  name: string,
  parentId: string | null = null,
  contextId = NEXXIA,
): QuickCandidate => ({ id, name, parentId, contextId });

const HELO = client("helo", "HElo Cosmetics");
const GEMOLOGY = client("gem", "Gemology", "helo");
const ORIGINE = client("ori", "Origine", "helo");
const CLIENTS = [HELO, GEMOLOGY, ORIGINE];

const SEO = { id: "seo-n", name: "SEO", contextId: NEXXIA };
const MODIFS = { id: "mod-n", name: "Modifs site", contextId: NEXXIA };
const SEO_T = { id: "seo-t", name: "SEO", contextId: TRUSTUP };
const TICKETING = { id: "tic-t", name: "Ticketing", contextId: TRUSTUP };
const CATEGORIES = [SEO, MODIFS, SEO_T, TICKETING];

const SOURCES = { clients: CLIENTS, categories: CATEGORIES };
const NO_SPACE = { contextId: null };

const token = (text: string): QuickToken => parseQuickInput(text).tokens[0]!;

const resolve = (
  text: string,
  contextId: string | null = null,
  sources = SOURCES,
) => resolveQuickInput(parseQuickInput(text), sources, { contextId });

describe("parseQuickInput", () => {
  it("découpe les jetons avec leur position et rend le titre restant", () => {
    const parsed = parseQuickInput("@gemology #seo Corriger les balises", 4);
    expect(parsed.tokens).toEqual([
      {
        sign: "@",
        query: "gemology",
        raw: "@gemology",
        start: 0,
        end: 9,
        closed: true,
        state: "armed",
      },
      {
        sign: "#",
        query: "seo",
        raw: "#seo",
        start: 10,
        end: 14,
        closed: true,
        state: "armed",
      },
    ]);
    expect(parsed.title).toBe("Corriger les balises");
  });

  it.each([
    "antoine@nexxia.be",
    "Apprendre C#",
    "#123",
    "Ticket #2 ouvert",
    "50% #2",
    "@ seul et # seul",
  ])("%j reste du texte, sans jeton ni menu", (text) => {
    const parsed = parseQuickInput(text);
    expect(parsed.tokens).toEqual([]);
    expect(parsed.title).toBe(text);
    expect(parsed.active).toBeNull();
  });

  it("garde le reste du texte quand un jeton est au milieu ou à la fin", () => {
    expect(parseQuickInput("Relancer @gemology demain").title).toBe(
      "Relancer demain",
    );
    expect(parseQuickInput("Relancer @gemology").title).toBe("Relancer");
  });

  it("donne le jeton sous le curseur", () => {
    const text = "Voir @gem puis #se";
    expect(parseQuickInput(text, 5).active).toBeNull();
    expect(parseQuickInput(text, 6).active?.raw).toBe("@gem");
    expect(parseQuickInput(text, 9).active?.raw).toBe("@gem");
    expect(parseQuickInput(text, 12).active).toBeNull();
    expect(parseQuickInput(text).active?.raw).toBe("#se");
  });

  it("donne le jeton qu'une espace vient de fermer", () => {
    expect(parseQuickInput("@ouate ").justClosed?.raw).toBe("@ouate");
    expect(parseQuickInput("@ouate ").active).toBeNull();
    expect(parseQuickInput("@ouate F").justClosed).toBeNull();
    expect(parseQuickInput("@ouate").justClosed).toBeNull();
  });
});

describe("resolveToken", () => {
  const context = { contextId: null };

  it.each(["@gemology", "@Gémology", "@GEMOLOGY"])(
    "%j se résout sur Gemology",
    (text) => {
      expect(resolveToken(token(text), CLIENTS, context)).toMatchObject({
        kind: "resolved",
        match: GEMOLOGY,
      });
    },
  );

  it("@GEMO propose Gemology dans le menu, sans le résoudre", () => {
    expect(resolveToken(token("@GEMO"), CLIENTS, context)).toEqual({
      kind: "menu",
      matches: [GEMOLOGY],
      exact: false,
    });
  });

  it.each(["@helocosm", "@cosm", "@helo"])(
    "%j trouve HElo Cosmetics, puis ses marques",
    (text) => {
      expect(resolveToken(token(text), CLIENTS, context)).toEqual({
        kind: "menu",
        matches: [HELO, GEMOLOGY, ORIGINE],
        exact: false,
      });
    },
  );

  it("un parent exact se résout, ses marques restent au menu", () => {
    expect(resolveToken(token("@helocosmetics"), CLIENTS, context)).toEqual({
      kind: "resolved",
      match: HELO,
      matches: [HELO, GEMOLOGY, ORIGINE],
    });
  });

  it("@modifssite trouve Modifs site", () => {
    expect(
      resolveToken(token("#modifssite"), CATEGORIES, context),
    ).toMatchObject({ kind: "resolved", match: MODIFS });
  });

  it("Ouate et Ouate France : pas de résolution automatique", () => {
    const ouate = client("o", "Ouate");
    const france = client("of", "Ouate France");
    expect(resolveToken(token("@ouate "), [france, ouate], context)).toEqual({
      kind: "menu",
      matches: [ouate, france],
      exact: true,
    });
  });

  it("sans correspondance : unresolved", () => {
    expect(resolveToken(token("@gemolgy"), CLIENTS, context)).toEqual({
      kind: "unresolved",
      matches: [],
    });
  });

  it("#seo sans espace : deux propositions, une par espace", () => {
    expect(resolveToken(token("#seo"), CATEGORIES, context)).toEqual({
      kind: "menu",
      matches: [SEO, SEO_T],
      exact: true,
    });
  });

  it("une catégorie hors de l'espace de la tâche n'est pas proposée", () => {
    const space = { contextId: NEXXIA };
    expect(resolveToken(token("#ticketing"), CATEGORIES, space).kind).toBe(
      "unresolved",
    );
    expect(resolveToken(token("#seo"), CATEGORIES, space)).toMatchObject({
      kind: "resolved",
      match: SEO,
    });
  });

  it("l'espace de la tâche ne filtre pas les clients", () => {
    expect(
      resolveToken(token("@gemology"), CLIENTS, { contextId: TRUSTUP }).kind,
    ).toBe("resolved");
  });

  it("classe les récents avant l'ordre alphabétique, 8 lignes au plus", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      client(`c${i}`, `Client ${String(i).padStart(2, "0")}`),
    );
    const result = resolveToken(token("@client"), many, {
      contextId: null,
      recentIds: ["c11"],
    });
    expect(result.matches).toHaveLength(MENU_MAX_ROWS);
    expect(result.matches.slice(0, 2).map((c) => c.id)).toEqual(["c11", "c0"]);
  });
});

describe("resolveQuickInput", () => {
  it("« @gemology #seo Corriger les balises » : client, SEO de Nexxia et titre", () => {
    expect(resolve("@gemology #seo Corriger les balises")).toEqual({
      client: GEMOLOGY,
      category: SEO,
      removedCategory: null,
      title: "Corriger les balises",
      unresolved: [],
    });
  });

  it("un second @ ou # remplace le premier", () => {
    const result = resolve("@gemology #seo @origine #modifssite Relancer");
    expect(result.client).toBe(ORIGINE);
    expect(result.category).toBe(MODIFS);
    expect(result.title).toBe("Relancer");
  });

  it("garde dans le titre un jeton non résolu et le signale", () => {
    const result = resolve("@gemolgy Test");
    expect(result.client).toBeNull();
    expect(result.title).toBe("@gemolgy Test");
    expect(result.unresolved.map((t) => t.raw)).toEqual(["@gemolgy"]);
  });

  it("« @gemology #ticketing » : catégorie de Trustup non proposée", () => {
    const result = resolve("@gemology #ticketing Trier");
    expect(result.category).toBeNull();
    expect(result.unresolved.map((t) => t.raw)).toEqual(["#ticketing"]);
  });

  it("une catégorie posée avant le client d'un autre espace est retirée", () => {
    const result = resolve("#ticketing @gemology Trier");
    expect(result.category).toBeNull();
    expect(result.removedCategory).toBe(TICKETING);
    expect(result.title).toBe("Trier");
    expect(result.unresolved).toEqual([]);
  });

  it("un # ambigu avant le client prend l'espace du client", () => {
    const result = resolve("#seo @gemology Trier");
    expect(result.category).toBe(SEO);
    expect(result.removedCategory).toBeNull();
    expect(result.unresolved).toEqual([]);
  });

  it("un # ambigu mis en attente est remplacé par le # tapé après lui", () => {
    const result = resolve("#seo #modifssite @gemology Trier");

    expect(result.category).toBe(MODIFS);
    expect(result.title).toBe("Trier");
    expect(result.unresolved).toEqual([]);
  });

  it("une catégorie retirée ne l'est plus quand une autre est posée ensuite", () => {
    const result = resolve("#ticketing @gemology #seo Trier");

    expect(result.category).toBe(SEO);
    expect(result.removedCategory).toBeNull();
    expect(result.title).toBe("Trier");
  });

  it("une catégorie résolue fixe l'espace des jetons suivants", () => {
    const result = resolve("#modifssite #seo Trier");

    expect(result.category).toBe(SEO);
    expect(result.title).toBe("Trier");
    expect(result.unresolved).toEqual([]);
  });

  it("un client remplace l'espace fixé par une catégorie", () => {
    const result = resolve("#ticketing @gemology #modifssite Trier");

    expect(result.client).toBe(GEMOLOGY);
    expect(result.category).toBe(MODIFS);
    expect(result.unresolved).toEqual([]);
  });

  it.each(["Voir #123, puis", "Voir #12.", "(cf #2) fait", "Quoi #7?!"])(
    "%j ne bloque pas l'envoi : des chiffres ponctués restent du texte",
    (text) => {
      expect(resolve(text)).toMatchObject({ title: text, unresolved: [] });
    },
  );

  it("respecte l'espace déjà posé", () => {
    expect(resolve("#seo Trier", TRUSTUP).category).toBe(SEO_T);
  });

  it("ignore un jeton désarmé, qui reste dans le titre", () => {
    const text = "@gemology Test";
    const marks = [disarm(token(text))];
    const result = resolveQuickInput(
      parseQuickInput(text, 3, marks),
      SOURCES,
      NO_SPACE,
    );
    expect(result).toMatchObject({
      client: null,
      title: text,
      unresolved: [],
    });
  });
});

describe("jeton désarmé", () => {
  const text = "@gemolgy Test";
  const marks = [disarm(token(text))];
  const states = (next: string, caret = next.length, from = text) =>
    parseQuickInput(
      next,
      caret,
      carryDisarmed(from, next, marks, caret),
    ).tokens.map((t) => t.state);

  it("ne s'ouvre plus sous le curseur", () => {
    const parsed = parseQuickInput(text, 4, marks);
    expect(parsed.tokens[0]?.state).toBe("disarmed");
    expect(parsed.active).toBeNull();
    expect(parsed.title).toBe(text);
  });

  it("reste désarmé quand le texte change autour de lui", () => {
    expect(states("@gemolgy Test des balises")).toEqual(["disarmed"]);
    expect(states("Revoir @gemolgy Test", 7)).toEqual(["disarmed"]);
    expect(states("@gemolgy", 8)).toEqual(["disarmed"]);
  });

  it("se réarme dès qu'on le modifie", () => {
    expect(states("@gemolgys Test", 9)).toEqual(["armed"]);
    expect(states("@gemolg Test", 7)).toEqual(["armed"]);
    expect(states("@gemology Test", 8)).toEqual(["armed"]);
  });

  it("suit son jeton, pas un double tapé devant", () => {
    expect(states("@gemolgy @gemolgy Test", 9)).toEqual(["armed", "disarmed"]);
  });

  it("est oublié quand le jeton est effacé puis retapé", () => {
    const gone = carryDisarmed(text, " Test", marks, 0);
    expect(gone).toEqual([]);
  });
});

describe("removeToken", () => {
  it.each([
    ["@gemology Test", "Test", 0],
    ["Voir @gemology demain", "Voir demain", 5],
    ["Voir @gemology", "Voir ", 5],
  ])("retire le jeton de %j", (text, next, caret) => {
    const [first] = parseQuickInput(text).tokens;
    expect(removeToken(text, first!)).toEqual({ text: next, caret });
  });
});

describe("module", () => {
  it("n'importe ni zod, ni React, ni server-only", () => {
    const source = readFileSync(
      join(process.cwd(), "src/modules/tasks/quick-syntax.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/from\s+["'](zod|react|server-only)/);
    expect(source).not.toMatch(/import\s+["']server-only/);
  });
});
