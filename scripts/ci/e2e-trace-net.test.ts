// @vitest-environment node
import { describe, expect, it } from "vitest";

import { summarizeNetwork } from "./e2e-trace-net.mjs";

const entry = (url: string, status: number, time: number, extra = {}) =>
  JSON.stringify({
    snapshot: {
      time,
      request: {
        method: "GET",
        url,
        headers: [{ name: "RSC", value: "1" }],
      },
      response: { status, ...extra },
    },
  });

describe("summarizeNetwork", () => {
  it("signale les échecs, redirections et lenteurs, sans paramètre d'URL ni en-tête", () => {
    const text = [
      entry("http://localhost:3100/tasks?secret=abc", -1, 61000, {
        _failureText: "net::ERR_ABORTED",
      }),
      entry("http://localhost:3100/login", 307, 20),
      entry("http://localhost:3100/lent", 200, 7000),
      entry("http://localhost:3100/ok", 200, 12),
      "pas du json",
    ].join("\n");
    const { total, lines } = summarizeNetwork(text);
    expect(total).toBe(4);
    expect(lines).toEqual([
      "GET /tasks RSC -> -1 net::ERR_ABORTED 61000 ms",
      "GET /login RSC -> 307 20 ms",
      "GET /lent RSC -> 200 7000 ms",
    ]);
    expect(lines.join("\n")).not.toContain("secret");
  });
});

describe("summarizeNetwork, jeton de partage", () => {
  it("masque le jeton d'un lien invité dans le chemin", () => {
    const { lines } = summarizeNetwork(
      entry("http://localhost:3100/l/AbCdEfGhIjKlMnOpQrStUv_-12", 500, 10),
    );
    expect(lines).toEqual(["GET /l/*** RSC -> 500 10 ms"]);
  });
});
