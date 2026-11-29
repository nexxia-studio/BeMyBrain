import { expect, test, type Page } from "@playwright/test";

import fr from "../messages/fr.json";
import { watchCspViolations } from "./csp";
import { signIn } from "./session";
import { uniqueTitle } from "./todo";

// Wishlist (spec listes, scénario 8 « Wishlist avec lien »). Jouable seulement sur une base migrée jusqu'à 0016
// (tables `wishlist_items`, `list_categories`). La page s'ouvre par l'URL directe : la CSP `img-src https:` est
// celle du document chargé (rechargement complet, tâche 44).
// Image distante : l'aperçu côté serveur n'atteint que des https publics sur le port 443 (garde SSRF, tâches 40
// et 41), jamais un serveur local ; et aucune image ne se saisit à la main. Le parcours « image locale affichée
// sur next start, aucun Referer reçu » demande donc de poser `image_url` par la base : à écrire à la tâche 49
// avec un accès de test à la base (les e2e n'en ont pas encore). Ici : création, variante localhost, lecture.
// raccourci: image affichée et absence de Referer non couvertes en e2e (voir ci-dessus) — tâche 49 ; les tests
// unitaires de `WishlistImage` verrouillent `referrerpolicy="no-referrer"`, `loading="lazy"` et le repli.
test.use({ locale: "fr-FR" });

const created: string[] = [];

test.beforeEach(async ({ context }) => {
  await context.clearCookies();
});

// Nettoyage : chaque envie de test est supprimée par le menu de sa ligne (confirmation), même après un échec.
test.afterEach(async ({ page }) => {
  const titles = [...new Set(created.splice(0))];
  if (titles.length === 0) return;
  await page.goto("/lists/wishlist");
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  for (const title of titles) {
    // Les achetées sont dans une section repliée : on la déplie pour les atteindre.
    const toggle = page.getByRole("button", {
      name: fr.wishlist.list.purchasedTitle,
    });
    if (
      (await toggle.count()) > 0 &&
      (await toggle.getAttribute("aria-expanded")) === "false"
    ) {
      await toggle.click();
    }
    while (
      (await page.getByRole("checkbox", { name: title, exact: true }).count()) >
      0
    ) {
      await removeWish(page, title);
    }
  }
  await page.reload();
  for (const title of titles) {
    await expect(
      page.getByRole("checkbox", { name: title, exact: true }),
    ).toHaveCount(0);
  }
});

async function removeWish(page: Page, title: string) {
  const rows = page.getByRole("checkbox", { name: title, exact: true });
  const before = await rows.count();
  await page
    .getByRole("button", {
      name: fr.wishlist.itemMenu.trigger.replace("{title}", title),
    })
    .first()
    .click();
  await page
    .getByRole("menuitem", { name: fr.wishlist.itemMenu.remove })
    .click();
  await page
    .getByRole("dialog", { name: fr.wishlist.remove.title })
    .getByRole("button", { name: fr.wishlist.remove.confirm })
    .click();
  await expect(rows).toHaveCount(before - 1);
}

const form = (page: Page) => page.locator("form[data-wishlist-form='add']");
const rowOf = (page: Page, title: string) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("checkbox", { name: title, exact: true }) });

async function addWish(
  page: Page,
  fields: { title: string; link?: string; price?: string; priority?: string },
) {
  const f = form(page);
  if (fields.link) {
    await f.getByLabel(fr.wishlist.form.linkLabel).fill(fields.link);
    // Sortie du champ : l'aperçu part (refusé ou sans image pour un lien local) ; jamais bloquant.
    await f.getByLabel(fr.wishlist.form.titleLabel).click();
  }
  await f.getByLabel(fr.wishlist.form.titleLabel).fill(fields.title);
  if (fields.price)
    await f.getByLabel(fr.wishlist.form.priceLabel).fill(fields.price);
  if (fields.priority)
    await f
      .getByRole("radio", { name: fields.priority })
      .check({ force: true });
  await f
    .getByLabel(fr.wishlist.form.categoryLabel)
    .selectOption({ label: fr.categories.base.wishlist.tech });
  await f.getByRole("button", { name: fr.wishlist.form.submit }).click();
}

test("une envie avec prix, priorité et catégorie apparaît dans la liste, sans violation de CSP", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  await signIn(page);
  await page.goto("/lists/wishlist");
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  const title = uniqueTitle("Casque");
  created.push(title);

  await addWish(page, {
    title,
    price: "19,90",
    priority: fr.wishlist.priorities.high,
  });

  const row = rowOf(page, title);
  await expect(row).toBeVisible();
  await expect(row).toContainText(/19,90\s*€/);
  await expect(row).toContainText(fr.categories.base.wishlist.tech);
  await expect(row).toContainText(fr.wishlist.priorities.high);
  await expect(form(page).getByLabel(fr.wishlist.form.titleLabel)).toHaveValue(
    "",
  );
  await page.reload();
  await expect(rowOf(page, title)).toBeVisible();
  expect(violations).toEqual([]);
});

test("variante : un lien local est refusé par l'aperçu, l'envie se crée sans image et sans erreur bloquante", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/wishlist");
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  const title = uniqueTitle("Lien local");
  created.push(title);

  await addWish(page, { title, link: "https://localhost:3000" });

  const row = rowOf(page, title);
  await expect(row).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(row.locator("img")).toHaveCount(0);
  await expect(
    row.getByRole("link", {
      name: fr.wishlist.list.openLink.replace("{title}", title),
    }),
  ).toHaveAttribute("rel", "noopener noreferrer");
});

test("un tap coche « acheté » : l'envie passe dans la section repliée, un tap la ramène", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/wishlist");
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  const title = uniqueTitle("Lampe");
  created.push(title);
  await addWish(page, { title });
  await page.getByRole("checkbox", { name: title, exact: true }).click();

  // Après le délai de 600 ms, la ligne quitte « À acheter » ; la section « Acheté » est repliée.
  await expect(
    page.getByRole("checkbox", { name: title, exact: true }),
  ).toHaveCount(0);
  const toggle = page.getByRole("button", {
    name: fr.wishlist.list.purchasedTitle,
  });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(
    page.getByRole("checkbox", { name: title, exact: true }),
  ).toHaveAttribute("aria-checked", "true");
});

// Scénario 9 « Catégories » : créer « Jardin », renommer « Tech » en « Électronique », supprimer « Jardin » : ses
// souhaits repassent en « Autre ». Jouable seulement sur une base migrée jusqu'à 0016.
// Renommer une catégorie de base fige son texte (pas de retour au libellé traduit) : le test remet « Tech » en
// `finally`, texte identique en français et en anglais ; la catégorie « Jardin » est supprimée même après un échec.
const manager = (page: Page) =>
  page.getByRole("dialog", { name: fr.categories.manager.title });
const openManager = async (page: Page) => {
  await page
    .getByRole("button", { name: fr.categories.manager.open, exact: true })
    .click();
  await expect(manager(page)).toBeVisible();
};
const categoryRowButton = (page: Page, template: string, name: string) =>
  manager(page).getByRole("button", {
    name: template.replace("{name}", name),
  });

async function renameCategory(page: Page, from: string, to: string) {
  await categoryRowButton(page, fr.categories.manager.rename, from).click();
  const field = manager(page).getByLabel(
    fr.categories.manager.renameField.replace("{name}", from),
  );
  await field.fill(to);
  await field.press("Enter");
  await expect(
    categoryRowButton(page, fr.categories.manager.rename, to),
  ).toBeVisible();
}

async function deleteCategory(page: Page, name: string) {
  await categoryRowButton(page, fr.categories.manager.remove, name).click();
  await manager(page)
    .getByRole("button", { name: fr.categories.manager.removeConfirm })
    .click();
  await expect(
    categoryRowButton(page, fr.categories.manager.remove, name),
  ).toHaveCount(0);
}

test("créer, renommer et supprimer une catégorie : les souhaits passent en « Autre »", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/wishlist");
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  const garden = `Jardin ${Date.now() % 100000}`;
  const title = uniqueTitle("Tondeuse");
  const tech = fr.categories.base.wishlist.tech;
  const other = fr.categories.base.wishlist.other;
  created.push(title);
  let renamed = false;

  try {
    await openManager(page);
    // « Autre » : aucune suppression proposée.
    await expect(
      categoryRowButton(page, fr.categories.manager.remove, other),
    ).toHaveCount(0);
    await manager(page).getByLabel(fr.categories.manager.newLabel).fill(garden);
    await manager(page)
      .getByRole("button", { name: fr.categories.manager.add })
      .click();
    await expect(
      categoryRowButton(page, fr.categories.manager.rename, garden),
    ).toBeVisible();

    await renameCategory(page, tech, "Électronique");
    renamed = true;
    await page.keyboard.press("Escape");
    await expect(manager(page)).toHaveCount(0);

    // Le sélecteur du formulaire suit : la nouvelle catégorie et le nouveau nom y sont.
    const select = form(page).getByLabel(fr.wishlist.form.categoryLabel);
    await expect(select.getByRole("option", { name: garden })).toHaveCount(1);
    await expect(
      select.getByRole("option", { name: "Électronique" }),
    ).toHaveCount(1);
    await form(page).getByLabel(fr.wishlist.form.titleLabel).fill(title);
    await select.selectOption({ label: garden });
    await form(page)
      .getByRole("button", { name: fr.wishlist.form.submit })
      .click();
    await expect(rowOf(page, title)).toContainText(garden);

    await openManager(page);
    await categoryRowButton(page, fr.categories.manager.remove, garden).click();
    await expect(manager(page).getByText(/1 envie passera en/)).toBeVisible();
    await manager(page)
      .getByRole("button", { name: fr.categories.manager.removeConfirm })
      .click();
    await expect(
      categoryRowButton(page, fr.categories.manager.remove, garden),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    await expect(rowOf(page, title)).toContainText(other);
    await page.reload();
    await expect(rowOf(page, title)).toContainText(other);
  } finally {
    await page.goto("/lists/wishlist");
    await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
    await openManager(page);
    if (
      (await categoryRowButton(
        page,
        fr.categories.manager.remove,
        garden,
      ).count()) > 0
    ) {
      await deleteCategory(page, garden);
    }
    if (renamed) await renameCategory(page, "Électronique", tech);
  }
});
