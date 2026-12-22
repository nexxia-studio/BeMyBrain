// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  MAX_LINES,
  type NetEntry,
  isNotable,
  safePath,
  summarize,
} from "../../e2e/network-summary";

const entry = (over: Partial<NetEntry>): NetEntry => ({
  method: "GET",
  url: "http://localhost:3100/tasks?secret=abc",
  rsc: true,
  kind: "response",
  status: 200,
  ms: 12,
  at: 1000,
  ...over,
});

describe("résumé réseau d'un test en échec", () => {
  it("note échecs, requêtes sans réponse, redirections, erreurs et lenteurs ; ignore le reste", () => {
    expect(isNotable(entry({}))).toBe(false);
    expect(isNotable(entry({ status: 307 }))).toBe(true);
    expect(isNotable(entry({ status: 500 }))).toBe(true);
    expect(isNotable(entry({ ms: 5001 }))).toBe(true);
    expect(
      isNotable(entry({ kind: "failed", failure: "net::ERR_ABORTED" })),
    ).toBe(true);
    expect(isNotable(entry({ kind: "pending", ms: 60000 }))).toBe(true);
    expect(isNotable(entry({ kind: "navigation" }))).toBe(true);
  });

  it("n'imprime que méthode, chemin, statut, durée et marque RSC, sans paramètre d'URL", () => {
    const text = summarize([
      entry({ kind: "pending", ms: 61000 }),
      entry({
        kind: "failed",
        failure: "net::ERR_ABORTED",
        url: "http://localhost:3100/tasks/abc?x=1",
        rsc: false,
      }),
      entry({ status: 307, url: "http://localhost:3100/login?next=%2Ftasks" }),
      entry({}),
    ]);
    expect(text).toContain("4 requêtes, 3 signalées ; 0 navigations");
    expect(text).toContain("+1.0 s GET /tasks RSC -> SANS RÉPONSE 61000 ms");
    expect(text).toContain("+1.0 s GET /tasks/abc -> ÉCHEC net::ERR_ABORTED");
    expect(text).toContain("+1.0 s GET /login RSC -> 307 12 ms");
    expect(text).not.toContain("secret");
    expect(text).not.toContain("next=");
  });

  it("range requêtes et navigations de la page par heure relative au début du test, sans paramètre d'URL", () => {
    const text = summarize([
      entry({ kind: "failed", failure: "net::ERR_ABORTED", at: 4200 }),
      entry({
        kind: "navigation",
        url: "http://localhost:3100/tasks/abc?view=board",
        at: 3100,
      }),
      entry({
        kind: "navigation",
        url: "http://localhost:3100/l/Jeton_42",
        at: 50,
      }),
      entry({ at: 3000 }),
    ]);
    expect(text.split("\n")).toEqual([
      "2 requêtes, 1 signalées ; 2 navigations",
      "+0.1 s NAVIGATION /l/***",
      "+3.1 s NAVIGATION /tasks/abc",
      "+4.2 s GET /tasks RSC -> ÉCHEC net::ERR_ABORTED 12 ms",
      "",
    ]);
  });

  it("au-delà de MAX_LINES, garde les dernières lignes, les plus proches de l'échec", () => {
    const many = Array.from({ length: MAX_LINES + 5 }, (_, i) =>
      entry({
        kind: "navigation",
        url: `http://localhost:3100/n${i}`,
        at: i * 100,
      }),
    );
    const lines = summarize(many).split("\n");
    expect(lines).toHaveLength(MAX_LINES + 2);
    expect(lines[1]).toContain("/n5");
    expect(lines.at(-2)).toContain(`/n${MAX_LINES + 4}`);
  });

  it("masque le jeton d'un lien invité", () => {
    expect(
      safePath("http://localhost:3100/l/AbCdEfGhIjKlMnOpQrStUv_-12?x=1"),
    ).toBe("/l/***");
  });
});
