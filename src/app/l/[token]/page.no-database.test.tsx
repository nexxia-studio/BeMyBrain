// @vitest-environment node
import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../../messages/fr.json";

// Vrai guest-db, pool factice : production sans DATABASE_GUEST_URL (quelques minutes après la fusion).
const createPool = vi.hoisted(() => vi.fn());
vi.mock("@/db/pool", () => ({ createPool }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "guest" | "shopping.aisles") =>
    createTranslator({ locale: "fr", messages, namespace }),
}));

const TOKEN = "Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmF";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("DATABASE_GUEST_URL", "");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("page invitée sans DATABASE_GUEST_URL", () => {
  it("sans DATABASE_GUEST_URL la page invitée rend sa page d'erreur neutre et rien d'autre n'est affecté", async () => {
    const params = { params: Promise.resolve({ token: TOKEN }) };
    const { default: Page } = await import("./page");

    // Pas de 404 : la page rend le message neutre.
    const html = renderToStaticMarkup(await Page(params));

    expect(html).toContain("Liste momentanément indisponible");
    expect(html).not.toMatch(/DATABASE|GUEST_URL|app_guest|Error/);
    expect(html).not.toContain(TOKEN);
    expect(createPool).not.toHaveBeenCalled();
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).not.toMatch(/DATABASE|app_guest/);
  });

  it("l'action d'ajout répond « unavailable » sans lever et sans citer la variable", async () => {
    const { addGuestItem, setGuestChecked } = await import("./actions");

    const added = await addGuestItem(TOKEN, "lait");
    const checked = await setGuestChecked(
      TOKEN,
      "11111111-1111-4111-8111-111111111111",
      true,
    );

    expect(added).toEqual({ ok: false, code: "unavailable" });
    expect(checked).toEqual({ ok: false, code: "unavailable" });
    expect(JSON.stringify([added, checked])).not.toMatch(/DATABASE/);
  });
});
