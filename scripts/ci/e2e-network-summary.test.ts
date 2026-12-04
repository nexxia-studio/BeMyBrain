// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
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
    expect(text).toContain("4 requêtes, 3 signalées");
    expect(text).toContain("GET /tasks RSC -> SANS RÉPONSE 61000 ms");
    expect(text).toContain("GET /tasks/abc -> ÉCHEC net::ERR_ABORTED");
    expect(text).toContain("GET /login RSC -> 307 12 ms");
    expect(text).not.toContain("secret");
    expect(text).not.toContain("next=");
  });

  it("masque le jeton d'un lien invité", () => {
    expect(
      safePath("http://localhost:3100/l/AbCdEfGhIjKlMnOpQrStUv_-12?x=1"),
    ).toBe("/l/***");
  });
});
