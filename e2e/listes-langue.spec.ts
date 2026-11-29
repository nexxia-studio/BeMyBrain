import { expect, type Page, test } from "@playwright/test";

import en from "../messages/en.json";
import fr from "../messages/fr.json";
import { signIn } from "./session";
import { uniqueTitle } from "./todo";

// Scénario 11 de la spec listes (langue), partie Courses : en anglais, les rayons, le champ d'ajout et les
// boutons de l'écran Courses suivent ; l'article saisi reste tel quel. Change la langue du compte e2e partagé :
// projet Playwright « langue » (seul, en série, à 1440 px), compte remis en français à la fin. Jouable seulement
// sur une base migrée (tables `shopping_*`, puis 0016 pour la Wishlist et la Bucket List) ; la page invitée a son propre parcours.
// Wishlist et Bucket List (PR C) : ici et non dans listes-envies.spec.ts, qui tourne en parallèle des autres parcours
// alors que changer de langue modifie le compte e2e partagé.
test.use({ locale: "fr-FR", viewport: { width: 1440, height: 900 } });
test.setTimeout(90_000);

const created: string[] = [];
const createdWishes: string[] = [];
const createdGoals: string[] = [];

test.afterEach(async ({ page, context }) => {
  await context.clearCookies();
  await signIn(page);
  await page.goto("/settings");
  await page
    .getByRole("button", { name: fr.settings.language.fr })
    .first()
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await page.goto("/lists/shopping");
  for (const label of created.splice(0)) {
    const rows = page.getByRole("checkbox", { name: label, exact: true });
    while ((await rows.count()) > 0) {
      const before = await rows.count();
      await page
        .getByRole("button", {
          name: fr.shopping.itemMenu.trigger.replace("{label}", label),
        })
        .first()
        .click();
      await page
        .getByRole("menuitem", { name: fr.shopping.itemMenu.remove })
        .click();
      await expect(rows).toHaveCount(before - 1);
    }
  }
  await expect(page.getByTestId("removed-toast")).toBeHidden({
    timeout: 10_000,
  });
  await removeAll(page, "/lists/wishlist", createdWishes.splice(0), {
    trigger: fr.wishlist.itemMenu.trigger,
    remove: fr.wishlist.itemMenu.remove,
    dialog: fr.wishlist.remove,
    expand: fr.wishlist.list.purchasedTitle,
  });
  await removeAll(page, "/lists/bucket", createdGoals.splice(0), {
    trigger: fr.bucket.itemMenu.trigger,
    remove: fr.bucket.itemMenu.remove,
    dialog: fr.bucket.remove,
    expand: fr.bucket.list.doneTitle,
  });
});

// Suppression des envies de test (compte remis en français avant) : menu de la ligne, puis confirmation.
async function removeAll(
  page: Page,
  path: string,
  titles: string[],
  names: {
    trigger: string;
    remove: string;
    dialog: { title: string; confirm: string };
    expand: string;
  },
) {
  if (titles.length === 0) return;
  await page.goto(path);
  const toggle = page.getByRole("button", { name: names.expand });
  if (
    (await toggle.count()) > 0 &&
    (await toggle.getAttribute("aria-expanded")) === "false"
  )
    await toggle.click();
  for (const title of titles) {
    const rows = page.getByRole("checkbox", { name: title, exact: true });
    while ((await rows.count()) > 0) {
      const before = await rows.count();
      await page
        .getByRole("button", { name: names.trigger.replace("{title}", title) })
        .first()
        .click();
      await page.getByRole("menuitem", { name: names.remove }).click();
      await page
        .getByRole("dialog", { name: names.dialog.title })
        .getByRole("button", { name: names.dialog.confirm })
        .click();
      await expect(rows).toHaveCount(before - 1);
    }
  }
}

test("en anglais, l'écran Courses est en anglais, l'article saisi reste tel quel", async ({
  page,
}) => {
  await signIn(page);
  const label = uniqueTitle("Lait");
  created.push(label);
  await page.goto("/lists/shopping");
  await page.getByRole("textbox", { name: fr.shopping.quickAdd.label }).click();
  await page.keyboard.type(label);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("checkbox", { name: label, exact: true }),
  ).toBeVisible();

  await page.goto("/settings");
  await page
    .getByRole("button", { name: fr.settings.language.en })
    .first()
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await page.goto("/lists/shopping");
  await expect(
    page.getByRole("heading", { level: 1, name: en.shopping.title }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: en.shopping.quickAdd.label }),
  ).toBeVisible();
  // Le rayon du lait (Dairy and eggs) porte son nom anglais ; le libellé saisi n'est pas traduit.
  await expect(
    page.getByRole("region", { name: en.shopping.aisles.dairyEggs }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: label, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: fr.shopping.aisles.dairyEggs }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: en.shopping.itemMenu.trigger.replace("{label}", label),
    }),
  ).toBeVisible();
});

async function setEnglish(page: Page) {
  await page.goto("/settings");
  await page
    .getByRole("button", { name: fr.settings.language.en })
    .first()
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
}

test("en anglais, la Wishlist suit : titre, formulaire, catégories de base, menu ; le titre saisi reste tel quel", async ({
  page,
}) => {
  await signIn(page);
  const title = uniqueTitle("Casque");
  createdWishes.push(title);
  await page.goto("/lists/wishlist");
  const add = page.locator("form[data-wishlist-form='add']");
  await add.getByLabel(fr.wishlist.form.titleLabel).fill(title);
  await add
    .getByLabel(fr.wishlist.form.categoryLabel)
    .selectOption({ label: fr.categories.base.wishlist.tech });
  await add.getByRole("button", { name: fr.wishlist.form.submit }).click();
  await expect(
    page.getByRole("checkbox", { name: title, exact: true }),
  ).toBeVisible();

  await setEnglish(page);
  await page.goto("/lists/wishlist");

  await expect(
    page.getByRole("heading", { level: 1, name: en.wishlist.title }),
  ).toBeVisible();
  const form = page.locator("form[data-wishlist-form='add']");
  await expect(form.getByLabel(en.wishlist.form.linkLabel)).toBeVisible();
  await expect(form.getByLabel(en.wishlist.form.categoryLabel)).toBeVisible();
  await expect(
    form
      .getByLabel(en.wishlist.form.categoryLabel)
      .getByRole("option", { name: en.categories.base.wishlist.other }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("checkbox", { name: title, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: en.wishlist.itemMenu.trigger.replace("{title}", title),
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: en.listsNav.label }),
  ).toBeVisible();
});

test("en anglais, la Bucket List suit : titre, formulaire, catégories de base, menu ; le titre saisi reste tel quel", async ({
  page,
}) => {
  await signIn(page);
  const title = uniqueTitle("Aurores");
  createdGoals.push(title);
  await page.goto("/lists/bucket");
  const add = page.locator("form[data-bucket-form='add']");
  await add.getByLabel(fr.bucket.form.titleLabel).fill(title);
  await add
    .getByLabel(fr.bucket.form.categoryLabel)
    .selectOption({ label: fr.categories.base.bucket.travel });
  await add.getByRole("button", { name: fr.bucket.form.submit }).click();
  await expect(
    page.getByRole("checkbox", { name: title, exact: true }),
  ).toBeVisible();

  await setEnglish(page);
  await page.goto("/lists/bucket");

  await expect(
    page.getByRole("heading", { level: 1, name: en.bucket.title }),
  ).toBeVisible();
  const form = page.locator("form[data-bucket-form='add']");
  await expect(form.getByLabel(en.bucket.form.dueLabel)).toBeVisible();
  await expect(
    form
      .getByLabel(en.bucket.form.categoryLabel)
      .getByRole("option", { name: en.categories.base.bucket.travel }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("checkbox", { name: title, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: en.bucket.itemMenu.trigger.replace("{title}", title),
    }),
  ).toBeVisible();
});
