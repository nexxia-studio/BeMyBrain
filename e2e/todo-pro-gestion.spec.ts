import { expect, type Page, test } from "@playwright/test";

import fr from "../messages/fr.json";
import { watchCspViolations } from "./csp";
import { signIn } from "./session";
import {
  detailDialog,
  openQuickAdd,
  setBoardPreferences,
  t,
  trashTasks,
} from "./todo";
import {
  addProTask,
  categoryMenu,
  categoryRow,
  cleanup,
  clientRow,
  createCategory,
  createClient,
  expectNoActiveLeftovers,
  NEXXIA,
  nameRe,
  openCategories,
  openClients,
  pickRef,
  proTitle,
  refChip,
  refOption,
  TRUSTUP,
  uniqueName,
} from "./todo-pro";

// Écrans de gestion de la spec todo-pro, joués par l'interface : scénario 1 (clients et marques), 8 (catégories
// d'un espace, sur des catégories créées par le test), 10 (archiver un parent). Le scénario 11 (langue) est dans
// `todo-pro-langue.spec.ts` : il change la langue du compte, il tourne dans le projet « langue ».
// Chaque test crée ses clients, catégories et tâches (noms uniques, `uniqueName`) et `cleanup()` les range ; la
// dernière lecture du fichier vérifie qu'aucune donnée active ne reste. Aucune dépendance aux catégories de départ.
test.use({ locale: "fr-FR" });
test.setTimeout(120_000);

// 390×844 sur mobile, 1280×800 sur ordinateur.
test.beforeEach(async ({ page }, testInfo) => {
  await page.setViewportSize(
    testInfo.project.name === "mobile"
      ? { width: 390, height: 844 }
      : { width: 1280, height: 800 },
  );
});

test.afterEach(async ({ page }) => {
  await cleanup(page);
});

/** Titre accessible des marques d'un parent : liste « Marques de <parent> ». */
const brandsList = (page: Page, parent: string) =>
  page.getByRole("list", { name: t("clients.brandsLabel", { name: parent }) });

test("scénario 1 : un client parent et ses trois marques se créent, les marques en retrait ; un nom sans accent est refusé", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const parent = uniqueName("HElo Cosmetics");
  const brands = [
    uniqueName("Gemology"),
    uniqueName("Origine"),
    uniqueName("Ouate"),
  ];
  await signIn(page);

  await createClient(page, parent, NEXXIA);
  for (const brand of brands) await createClient(page, brand, NEXXIA, parent);

  await openClients(page);
  await expect(clientRow(page, parent)).toBeVisible();
  const list = brandsList(page, parent);
  for (const brand of brands) {
    await expect(
      list.getByRole("button", { name: nameRe(brand) }),
    ).toBeVisible();
  }
  await expect(list.getByRole("listitem")).toHaveCount(3);

  // « Gémology » et « Gemology » ne font qu'un nom (même clé) : refus, la feuille reste ouverte.
  await page
    .getByRole("region", { name: NEXXIA, exact: true })
    .getByRole("button", { name: fr.clients.add })
    .click();
  const sheet = page.getByRole("dialog", {
    name: fr.clients.sheet.createTitle,
  });
  await sheet
    .getByLabel(fr.clients.sheet.nameLabel, { exact: true })
    .fill(brands[0].replace("Gemology", "Gémology"));
  await sheet
    .getByRole("button", { name: fr.clients.sheet.create, exact: true })
    .click();
  await expect(sheet.getByRole("alert")).toHaveText(
    fr.clients.errors.client_name_taken,
  );
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  expect(violations).toEqual([]);
});

test("scénario 8 : catégories propres à un espace, ajout, ordre, archivage ; l'ajout rapide ne propose que celles de l'espace du client", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const alpha = uniqueName("Alpha");
  const bravo = uniqueName("Bravo");
  const charlie = uniqueName("Charlie");
  const delta = uniqueName("Delta");
  const client = uniqueName("Client Trustup");
  await signIn(page);

  await createCategory(page, alpha, TRUSTUP);
  await createCategory(page, bravo, TRUSTUP);
  await createCategory(page, charlie, TRUSTUP);
  await createCategory(page, delta, NEXXIA);
  await createClient(page, client, TRUSTUP);

  // Charlie, créée après Bravo, passe au-dessus d'elle.
  await openCategories(page, TRUSTUP);
  const rows = page.getByRole("list", {
    name: t("taskCategories.listLabel", { space: TRUSTUP }),
  });
  const order = async () => {
    const texts = await rows.getByRole("listitem").allInnerTexts();
    return (
      texts.findIndex((text) => text.includes(charlie)) -
      texts.findIndex((text) => text.includes(bravo))
    );
  };
  expect(await order()).toBeGreaterThan(0);
  await categoryMenu(page, charlie).click();
  await page
    .getByRole("menuitem", { name: fr.taskCategories.menu.moveUp })
    .click();
  await expect.poll(order).toBeLessThan(0);

  // Alpha archivée : elle quitte la liste, l'interrupteur « Archivées » la montre.
  await categoryMenu(page, alpha).click();
  await page
    .getByRole("menuitem", { name: fr.taskCategories.menu.archive })
    .click();
  await expect(categoryRow(page, alpha)).toHaveCount(0);
  await page
    .getByRole("switch", { name: fr.taskCategories.archivedToggle })
    .click();
  await expect(categoryRow(page, alpha)).toBeVisible();

  // Ajout rapide avec le client Trustup : les catégories de Trustup, dans leur ordre, sans l'archivée ni celle de Nexxia.
  await page.goto("/tasks");
  await setBoardPreferences(page, { view: "list", side: "pro" });
  await page.goto("/tasks");
  const dialog = await openQuickAdd(page);
  await pickRef(page, dialog, "client", client);
  await refChip(dialog, "category").click();
  await expect(refOption(page, bravo)).toBeVisible();
  await expect(refOption(page, charlie)).toBeVisible();
  await expect(refOption(page, alpha)).toHaveCount(0);
  await expect(refOption(page, delta)).toHaveCount(0);
  const [charlieBox, bravoBox] = await Promise.all([
    refOption(page, charlie).boundingBox(),
    refOption(page, bravo).boundingBox(),
  ]);
  expect(charlieBox!.y).toBeLessThan(bravoBox!.y);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(violations).toEqual([]);
});

test("scénario 10 : archiver un parent archive ses marques (menus, tâches « archivé »), le désarchiver les ramène", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const parent = uniqueName("HElo Cosmetics");
  const brands = [
    uniqueName("Gemology"),
    uniqueName("Origine"),
    uniqueName("Ouate"),
  ];
  const title = proTitle("Relancer la marque");
  await signIn(page);
  await createClient(page, parent, NEXXIA);
  for (const brand of brands) await createClient(page, brand, NEXXIA, parent);
  await page.goto("/tasks");
  await setBoardPreferences(page, { view: "list", side: "pro" });
  await page.goto("/tasks");
  const taskId = await addProTask(page, title, { client: brands[0] });

  // Archiver le parent : la liste ne montre plus ni lui ni ses marques.
  await openClients(page);
  await clientRow(page, parent).click();
  const sheet = page.getByRole("dialog", { name: fr.clients.sheet.editTitle });
  await sheet
    .getByRole("button", { name: fr.clients.sheet.archive, exact: true })
    .click();
  await expect(sheet).toBeHidden();
  await expect(clientRow(page, parent)).toHaveCount(0);
  for (const brand of brands)
    await expect(clientRow(page, brand)).toHaveCount(0);

  // Le menu Client de l'ajout rapide ne propose plus la marque.
  await page.goto("/tasks");
  const dialog = await openQuickAdd(page);
  await refChip(dialog, "client").click();
  await page
    .getByRole("searchbox", { name: fr.tasks.quickAdd.client.search })
    .fill(brands[0]);
  await expect(
    page.getByText(t("tasks.quickAdd.client.noMatch", { name: brands[0] })),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // La tâche garde sa marque, marquée « archivé ».
  await page.goto(`/tasks/${taskId}`);
  await expect(
    detailDialog(page).getByRole("button", {
      name: t("tasks.quickAdd.client.menuLabel", {
        current: t("tasks.detail.client.archived", { name: brands[0] }),
      }),
    }),
  ).toBeVisible();

  // Désarchiver le parent ramène les trois marques (interrupteur « Archivés » éteint ensuite).
  await openClients(page);
  const toggle = page.getByRole("switch", { name: fr.clients.archivedToggle });
  await toggle.click();
  await clientRow(page, parent).click();
  await sheet
    .getByRole("button", {
      name: t("clients.sheet.unarchive", { name: parent }),
    })
    .click();
  await expect(sheet).toBeHidden();
  await toggle.click();
  await expect(clientRow(page, parent)).toBeVisible();
  for (const brand of brands)
    await expect(clientRow(page, brand)).toBeVisible();
  await trashTasks(page, [taskId]);
  expect(violations).toEqual([]);
});

// Dernier test du fichier : aucune donnée active ne reste de ces parcours (les clients et catégories archivés restent).
test("fin de fichier : aucune tâche, aucun client ni aucune catégorie actifs ne restent", async ({
  page,
}) => {
  await signIn(page);
  await expectNoActiveLeftovers(page);
});
