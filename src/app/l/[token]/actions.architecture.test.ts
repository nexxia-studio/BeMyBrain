import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "src/app/l/[token]");
const source = readFileSync(join(DIR, "actions.ts"), "utf8");

describe("actions de l'invité : surface", () => {
  it("aucune action de suppression, renommage ou vidage : exactement addGuestItem et setGuestChecked", async () => {
    const exported = [
      ...source.matchAll(
        /^export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm,
      ),
    ].map((m) => m[1]);
    const reexports = source.match(/^export\s*(?:\{|\*)/m);

    expect(exported.sort()).toEqual(["addGuestItem", "setGuestChecked"]);
    expect(reexports).toBeNull();
    // Le module chargé n'expose, lui non plus, rien d'autre (types effacés).
    const mod = await import("./actions");
    expect(Object.keys(mod).sort()).toEqual([
      "addGuestItem",
      "setGuestChecked",
    ]);
  });

  it("n'appelle que les fonctions guest-db d'ajout, de cochage et de lecture des corrections", () => {
    const block =
      source.match(/import \{([^}]*)\} from "@\/db\/guest-db"/)?.[1] ?? "";
    const used = [...block.matchAll(/\bguest[A-Z]\w+/g)].map((m) => m[0]);

    expect([...new Set(used)].sort()).toEqual([
      "guestAddItem",
      "guestReadOverrides",
      "guestSetChecked",
    ]);
  });

  it("n'importe ni drizzle, ni la base de l'app, ni la session", () => {
    expect(source).not.toMatch(
      /drizzle|@\/db\/(client|admin|user-db)|@\/lib\/session/,
    );
  });
});
