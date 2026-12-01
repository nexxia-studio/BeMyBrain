// @vitest-environment node
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../../messages/en.json";
import messages from "../../../../messages/fr.json";

const guestReadList = vi.hoisted(() => vi.fn());
const guestReadOverrides = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());
const current = vi.hoisted(() => ({ locale: "fr" as "fr" | "en" }));

vi.mock("@/db/guest-db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/db/guest-db")>()),
  guestReadList,
  guestReadOverrides,
}));
vi.mock("@sentry/nextjs", () => ({ captureException }));
// Composants client rendus à plat : routeur factice (pas d'App Router monté ici).
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "guest" | "shopping.aisles") =>
    createTranslator({
      locale: current.locale,
      messages: current.locale === "en" ? en : messages,
      namespace,
    }),
}));

import { GuestDbError } from "@/db/guest-db";

import { metadata } from "./layout";
import GuestListPage from "./page";
import { hashGuestToken } from "./token";

const TOKEN = "Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmF";
const ITEM_ID = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_ID = "22222222-2222-4222-8222-222222222222";
const LIST_ID = "33333333-3333-4333-8333-333333333333";

const LIST = {
  name: "Courses",
  rev: 7,
  channel_id: "44444444-4444-4444-8444-444444444444",
  aisle_order: ["dairyEggs", "produce"],
  items: [
    {
      id: ITEM_ID,
      label: "lait",
      aisle_key: "dairyEggs",
      checked_at: null,
      added_by_guest: false,
    },
    {
      id: "55555555-5555-4555-8555-555555555555",
      label: "pommes",
      aisle_key: "produce",
      checked_at: "2026-11-28T10:00:00Z",
      added_by_guest: true,
    },
  ],
  // Champs qu'une réponse de la base ne devrait jamais porter : rien ne doit en sortir au rendu.
  workspace_id: WORKSPACE_ID,
  list_id: LIST_ID,
  token_hash: "h".repeat(64),
};

const params = (token = TOKEN) => ({ params: Promise.resolve({ token }) });

async function render(token = TOKEN) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="fr" messages={messages}>
      {await GuestListPage(params(token))}
    </NextIntlClientProvider>,
  );
}

async function statusOf(token: string) {
  try {
    await GuestListPage(params(token));
    return 200;
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    return digest.endsWith(";404") ? 404 : -1;
  }
}

beforeEach(() => {
  current.locale = "fr";
  guestReadList.mockResolvedValue(LIST);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("page invitée /l/[token]", () => {
  it("lit la liste par le hachage du jeton, jamais par le jeton", async () => {
    await render();

    expect(guestReadList).toHaveBeenCalledWith(hashGuestToken(TOKEN));
    expect(guestReadList).not.toHaveBeenCalledWith(TOKEN);
  });

  it("montre le nom, les rayons dans l'ordre du propriétaire et les cochés barrés", async () => {
    const html = await render();

    expect(html).toContain("Courses");
    expect(html.indexOf("Crèmerie")).toBeLessThan(html.indexOf("Fruits"));
    expect(html).toContain("lait");
    // Coché : `aria-checked="true"` et libellé barré ; non coché : ni l'un ni l'autre.
    expect(html).toMatch(
      /aria-checked="true"[^>]*line-through|line-through[^>]*aria-checked="true"/,
    );
    expect(html).toMatch(/aria-checked="false"/);
    // L'invité ne voit pas la pastille « invité » (réservée au propriétaire).
    expect(html).not.toContain("invité");
  });

  it("titre : le nom par défaut suit la langue, un nom saisi n'est jamais traduit (BRAIN-104)", async () => {
    current.locale = "en";
    const byDefault = await render();
    expect(byDefault).toMatch(/<h1[^>]*>Groceries<\/h1>/);

    guestReadList.mockResolvedValue({ ...LIST, name: "Courses du samedi" });
    const typed = await render();
    expect(typed).toMatch(/<h1[^>]*>Courses du samedi<\/h1>/);
  });

  it("ne lit pas les corrections du propriétaire pour afficher", async () => {
    await render();

    expect(guestReadOverrides).not.toHaveBeenCalled();
  });

  it("ne contient aucune donnée hors de la liste du lien (ni workspace_id, ni list_id, ni corrections, ni token_hash)", async () => {
    const html = await render();

    for (const hidden of [
      WORKSPACE_ID,
      LIST_ID,
      LIST.token_hash,
      LIST.channel_id,
      "workspace_id",
      "list_id",
      "token_hash",
      "channel_id",
      "override",
    ])
      expect(html).not.toContain(hidden);
    expect(html).not.toContain(ITEM_ID);
  });

  it("le jeton n'apparaît ni dans le HTML rendu, ni dans un message d'erreur, ni dans console.* / Sentry", async () => {
    guestReadList.mockResolvedValueOnce(LIST);
    const ok = await render();
    guestReadList.mockRejectedValue(new GuestDbError("unavailable", "08006"));
    const down = await render();
    guestReadList.mockRejectedValue(new Error(`pilote ${TOKEN}`));
    const crashed = await render();

    for (const html of [ok, down, crashed]) expect(html).not.toContain(TOKEN);
    const logged = JSON.stringify([
      vi.mocked(console.error).mock.calls,
      captureException.mock.calls.map(([error, hint]) => [
        (error as Error).message,
        hint,
      ]),
    ]);
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain("pilote");
  });

  it("aucune ressource externe : ni image, ni lien, ni script, ni feuille, ni adresse http(s)", async () => {
    const html = await render();

    // `<form>` : le champ d'ajout (sans attribut `action`, vérifié plus bas).
    expect(html).not.toMatch(/<(img|a|link|script|iframe|style)\b/i);
    // Seul l'espace de noms XML des icônes en ligne (lucide) est toléré : ce n'est pas une adresse appelée.
    expect(
      html.replaceAll('xmlns="http://www.w3.org/2000/svg"', ""),
    ).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/\b(src|href|action)=/);
  });

  it("noindex en balise (robots) et pas de référent", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.referrer).toBe("no-referrer");
  });
});

describe("page invitée : lien invalide", () => {
  it("jeton mal formé, inconnu ou révoqué : même 404, la base n'est appelée que pour le bien formé", async () => {
    guestReadList.mockRejectedValue(new GuestDbError("invalid-link", "GL001"));
    const unknownOrRevoked = await statusOf("C".repeat(43));
    const malformed = await statusOf("trop-court");
    const empty = await statusOf("");
    const withSlash = await statusOf(`${"D".repeat(42)}/`);

    expect([unknownOrRevoked, malformed, empty, withSlash]).toEqual([
      404, 404, 404, 404,
    ]);
    expect(guestReadList).toHaveBeenCalledTimes(1);
  });

  it("un lien invalide n'est pas journalisé comme une panne", async () => {
    guestReadList.mockRejectedValue(new GuestDbError("invalid-link", "GL001"));

    await statusOf("E".repeat(43));

    expect(console.error).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
  });
});

describe("page invitée : panne", () => {
  it.each(["unavailable", "busy", "isolation"] as const)(
    "%s : page d'erreur neutre, pas de 404, aucun détail",
    async (kind) => {
      guestReadList.mockRejectedValue(new GuestDbError(kind, "55P03"));

      const html = await render();

      expect(await statusOf(TOKEN)).toBe(200);
      expect(html).toContain("Liste momentanément indisponible");
      expect(html).not.toContain("55P03");
      expect(html).not.toContain("Courses");
      expect(html).not.toContain(kind === "busy" ? "GuestDbError" : "55P03");
    },
  );

  it("une erreur inattendue du pilote rend la même page neutre, sans son message", async () => {
    guestReadList.mockRejectedValue(
      Object.assign(new Error("connect ECONNREFUSED ep-secret-host"), {
        client: { password: "pw" },
      }),
    );

    const html = await render();

    expect(html).toContain("Liste momentanément indisponible");
    expect(html).not.toContain("ep-secret-host");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      "ep-secret-host",
    );
    expect(JSON.stringify(captureException.mock.calls)).not.toContain(
      "ep-secret-host",
    );
  });
});
