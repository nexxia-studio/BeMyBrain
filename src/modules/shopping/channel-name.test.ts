// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { channelName } from "./channel-name";

const ID = "0b9f6d3e-7c1a-4e2b-9a55-3f2d1c0b8a77";

afterEach(() => vi.unstubAllEnvs());

describe("channelName", () => {
  it.each([
    ["production", "prod:"],
    ["preview", "preview:"],
    ["development", "dev:"],
    ["n'importe quoi", "dev:"],
  ])("VERCEL_ENV=%s → préfixe %s", (env, prefix) => {
    vi.stubEnv("VERCEL_ENV", env);

    expect(channelName(ID)).toBe(`${prefix}shopping:${ID}`);
  });

  it("VERCEL_ENV absente ou vide → dev:", () => {
    vi.stubEnv("VERCEL_ENV", "");

    expect(channelName(ID)).toBe(`dev:shopping:${ID}`);
  });

  it("le préfixe ne vient d'aucune entrée client : un identifiant déjà préfixé est refusé", () => {
    vi.stubEnv("VERCEL_ENV", "preview");

    expect(() => channelName(`prod:shopping:${ID}`)).toThrow();
    expect(() => channelName(`prod:${ID}`)).toThrow();
  });

  it.each(["", "abc", "../x", `${ID}:*`, `${ID}\n`, `*`, 12 as never])(
    "refuse un identifiant qui n'est pas un uuid (%s)",
    (bad) => {
      expect(() => channelName(bad)).toThrow();
    },
  );

  it("met l'uuid en minuscules", () => {
    vi.stubEnv("VERCEL_ENV", "production");

    expect(channelName(ID.toUpperCase())).toBe(`prod:shopping:${ID}`);
  });
});
