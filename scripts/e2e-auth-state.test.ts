// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("état de connexion des e2e", () => {
  it("ignore le dossier .auth dans git : il contient des cookies de session", () => {
    const result = spawnSync("git", [
      "check-ignore",
      "-q",
      ".auth/desktop.json",
    ]);

    expect(result.status).toBe(0);
  });

  it("n'y suit aucun fichier", () => {
    const tracked = execFileSync("git", ["ls-files", ".auth"]).toString();

    expect(tracked).toBe("");
  });
});
