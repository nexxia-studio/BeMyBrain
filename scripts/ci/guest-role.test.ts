// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { setGuestRolePassword } from "./guest-role.mjs";

const OWNER_URL =
  "postgresql://neondb_owner:npg_owner@ep-fake-9.eu-central-1.aws.neon.example/neondb?sslmode=require";
const PASSWORD = "ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56";

describe("mot de passe", () => {
  it("refuse un mot de passe non hexadécimal ou trop court (injection dans le littéral)", async () => {
    const f = { fetch: vi.fn() as unknown as typeof fetch };
    await expect(setGuestRolePassword(f, OWNER_URL, "pencil")).rejects.toThrow(
      "refusé",
    );
    await expect(
      setGuestRolePassword(f, OWNER_URL, `${PASSWORD}'; DROP ROLE x; --`),
    ).rejects.toThrow("refusé");
    expect(f.fetch).not.toHaveBeenCalled();
  });
});

describe("setGuestRolePassword", () => {
  it("envoie ALTER ROLE avec le mot de passe hexadécimal", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    await setGuestRolePassword(
      { fetch: fetchMock as unknown as typeof fetch },
      OWNER_URL,
      PASSWORD,
    );

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://ep-fake-9.eu-central-1.aws.neon.example/sql");
    const body = JSON.parse(init.body as string) as { query: string };
    expect(body.query).toBe(
      `ALTER ROLE app_guest WITH LOGIN PASSWORD '${PASSWORD}'`,
    );
  });

  it("échec HTTP : message fixe, ni hôte ni corps", async () => {
    const fetchMock = vi.fn(
      async () => new Response("ep-fake-9 secret", { status: 500 }),
    );
    const error = await setGuestRolePassword(
      { fetch: fetchMock as unknown as typeof fetch },
      OWNER_URL,
      PASSWORD,
    ).catch((e: Error) => e);
    expect((error as Error).message).toContain("HTTP 500");
    expect((error as Error).message).not.toMatch(/ep-fake|secret/);
  });

  it("réseau coupé : message fixe sans la cause", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("getaddrinfo ep-fake-9");
    });
    const error = await setGuestRolePassword(
      { fetch: fetchMock as unknown as typeof fetch },
      OWNER_URL,
      PASSWORD,
    ).catch((e: Error) => e);
    expect((error as Error).message).not.toContain("ep-fake");
  });
});
