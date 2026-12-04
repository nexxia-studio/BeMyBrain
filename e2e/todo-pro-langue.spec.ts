import { expect, type Page, test } from "@playwright/test";
import { createTranslator } from "next-intl";

import en from "../messages/en.json";
import fr from "../messages/fr.json";
import { watchCspViolations } from "./csp";
import { signIn } from "./session";
import { setBoardPreferences } from "./todo";
import {
  cleanup,
  createCategory,
  createClient,
  NEXXIA,
  uniqueName,
} from "./todo-pro";

// Scénario 11 de la spec todo-pro (langue) : en anglais, les écrans de gestion, les menus de l'ajout rapide, les
// filtres et les messages sont en anglais ; les noms de clients et de catégories restent tels quels.
// Modifie la langue du compte e2e partagé : tourne dans le projet Playwright « langue » (seul, en série, après
// les autres, à 1440 px) et remet le compte en français à la fin, même après un échec (puis range).
test.use({ locale: "fr-FR", viewport: { width: 1440, height: 900 } });
test.setTimeout(120_000);

const tEn = createTranslator({ locale: "en", messages: en });

/** Textes français des écrans concernés qui diffèrent de leur traduction anglaise. */
function frenchOnlyTexts(): string[] {
  const texts: string[] = [];
  const walk = (frValue: unknown, enValue: unknown) => {
    if (typeof frValue === "string") {
      if (frValue !== enValue && frValue.length >= 4 && !/[{<]/.test(frValue)) {
        texts.push(frValue);
      }
      return;
    }
    if (typeof frValue === "object" && frValue !== null) {
      for (const [key, value] of Object.entries(frValue)) {
        walk(value, (enValue as Record<string, unknown> | undefined)?.[key]);
      }
    }
  };
  walk(fr.clients, en.clients);
  walk(fr.taskCategories, en.taskCategories);
  walk(fr.tasks.filters, en.tasks.filters);
  walk(fr.tasks.quickAdd.client, en.tasks.quickAdd.client);
  walk(fr.tasks.quickAdd.category, en.tasks.quickAdd.category);
  return texts;
}

const FRENCH_ONLY = frenchOnlyTexts();

/** Textes français de la page, contenu saisi (`typed`) et noms d'espaces retirés. */
async function frenchLeftovers(page: Page, typed: string[]) {
  let text = await page.locator("body").evaluate((body) => {
    const copy = body.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("script, style").forEach((node) => node.remove());
    return copy.textContent ?? "";
  });
  for (const value of [...typed, NEXXIA, "Trustup", "Privé"]) {
    text = text.replaceAll(value, "");
  }
  return FRENCH_ONLY.filter((value) => text.includes(value));
}

test.beforeEach(async ({ context }) => {
  await context.clearCookies();
});

// Remet le compte en français, même après un échec : les autres parcours l'attendent. Puis range.
test.afterEach(async ({ page, context }) => {
  await context.clearCookies();
  await signIn(page);
  await page.goto("/settings");
  await page
    .getByRole("button", { name: fr.settings.language.fr })
    .first()
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await cleanup(page);
});

test("en anglais, gestion des clients et des catégories, menus, filtres et messages sont en anglais, les noms saisis restent tels quels", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const client = uniqueName("Gemology");
  const category = uniqueName("Modifs site");
  await signIn(page);
  await createClient(page, client, NEXXIA);
  await createCategory(page, category, NEXXIA);

  await page.goto("/settings");
  await page
    .getByRole("group", { name: fr.settings.language.title })
    .getByRole("button", { name: fr.settings.language.en })
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  // Réglages > Clients : titre, bouton, interrupteur ; un nom refusé (déjà pris) se dit en anglais.
  await page.goto("/settings/clients");
  await expect(
    page.getByRole("heading", { level: 1, name: en.clients.title }),
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: en.clients.archivedToggle }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: client })).toBeVisible();
  await expect(await frenchLeftovers(page, [client, category])).toEqual([]);
  await page
    .getByRole("region", { name: NEXXIA, exact: true })
    .getByRole("button", { name: en.clients.add })
    .click();
  const sheet = page.getByRole("dialog", {
    name: en.clients.sheet.createTitle,
  });
  await sheet
    .getByLabel(en.clients.sheet.nameLabel, { exact: true })
    .fill(client);
  await sheet
    .getByRole("button", { name: en.clients.sheet.create, exact: true })
    .click();
  await expect(sheet.getByRole("alert")).toHaveText(
    en.clients.errors.client_name_taken,
  );
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  // Réglages > Catégories.
  await page.goto("/settings/categories");
  await expect(
    page.getByRole("heading", { level: 1, name: en.taskCategories.title }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: en.taskCategories.add }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: tEn("taskCategories.menu.trigger", { name: category }),
    }),
  ).toBeVisible();
  await expect(await frenchLeftovers(page, [client, category])).toEqual([]);

  // Filtres de la liste Pro et menus de l'ajout rapide.
  await page.goto("/tasks");
  await setBoardPreferences(page, { view: "list", side: "pro" });
  await page.goto("/tasks");
  await expect(
    page.getByRole("button", {
      name: tEn("tasks.filters.client.menuLabel", {
        current: en.tasks.filters.client.all,
      }),
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: tEn("tasks.filters.category.menuLabel", {
        current: en.tasks.filters.category.all,
      }),
    }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: tEn("tasks.filters.client.menuLabel", {
        current: en.tasks.filters.client.all,
      }),
    })
    .click();
  await expect(
    page.getByRole("menuitemradio", { name: en.tasks.filters.client.none }),
  ).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: en.tasks.filters.client.manage }),
  ).toBeVisible();
  await expect(await frenchLeftovers(page, [client, category])).toEqual([]);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: en.quickAdd.open }).first().click();
  const dialog = page.getByRole("dialog", {
    name: en.quickAdd.types.task.title,
  });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", {
      name: tEn("tasks.quickAdd.client.menuLabel", {
        current: en.tasks.quickAdd.client.none,
      }),
    })
    .click();
  await page
    .getByRole("searchbox", { name: en.tasks.quickAdd.client.search })
    .fill("zzz-introuvable");
  await expect(
    page.getByText(
      tEn("tasks.quickAdd.client.noMatch", { name: "zzz-introuvable" }),
    ),
  ).toBeVisible();
  await expect(
    await frenchLeftovers(page, [client, category, "zzz-introuvable"]),
  ).toEqual([]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(violations).toEqual([]);
});
