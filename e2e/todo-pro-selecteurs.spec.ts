import { expect, type BrowserContext, type Page, test } from "@playwright/test";

import fr from "../messages/fr.json";
import { watchCspViolations } from "./csp";
import { signIn } from "./session";
import {
  boardCard,
  detailDialog,
  filterContext,
  isDesktop,
  openBoard,
  openQuickAdd,
  quickAddTitle,
  setBoardPreferences,
  submitQuickAdd,
  switchSide,
  t,
  taskLink,
} from "./todo";
import {
  addProTask,
  cleanup,
  clientRow,
  createCategory,
  createClient,
  expectNoActiveLeftovers,
  NEXXIA,
  nameRe,
  openClients,
  pickRef,
  proTitle,
  trackTask,
  refChip,
  TRUSTUP,
  uniqueName,
} from "./todo-pro";

// Sélecteurs, filtres et espace de la spec todo-pro : scénario 3 (saisie par les pastilles), 7 (filtres de la
// liste et du tableau ; « Par client » arrive en PR B), 9 (changer d'espace), et le critère « une adresse
// filtrée ne change pas les cookies de côté et d'espace ». La puce « récente » du scénario 3 est de la PR B :
// ici, le client se choisit par la pastille Client (même résultat, aucun signe tapé).
// Chaque test crée ses clients, catégories et tâches (noms uniques) et `cleanup()` les range ; la dernière lecture
// du fichier vérifie que l'espace Trustup est vide de tâches et qu'aucune donnée active ne reste.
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

/** Ouvre `/tasks` côté Pro, en liste, tous espaces. */
async function openProList(page: Page, query = "") {
  await page.goto("/tasks");
  await setBoardPreferences(page, { view: "list", side: "pro" });
  await page.goto(`/tasks${query}`);
  await expect(
    page.getByRole("heading", { level: 1, name: fr.tasks.list.title }),
  ).toBeVisible();
}

const filterTrigger = (page: Page, field: "client" | "category") =>
  page.getByRole("button", {
    name: new RegExp(`^${fr.tasks.filters[field].label} :`),
  });

/** Choisit une ligne du menu de filtre (nom saisi, ou texte « Tous » / « Sans client »…) et attend l'adresse. */
async function chooseFilter(
  page: Page,
  field: "client" | "category",
  row: string | RegExp,
  current: string,
) {
  await filterTrigger(page, field).click();
  await page
    .getByRole("menuitemradio", { name: row, exact: typeof row === "string" })
    .click();
  await expect(filterTrigger(page, field)).toHaveAttribute(
    "aria-label",
    t(`tasks.filters.${field}.menuLabel`, { current }),
  );
}

test("scénario 3 : client et catégorie se posent aux pastilles sans rien taper ; le client reste pour la tâche suivante ; côté Privé, choisir un client passe en Pro", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const client = uniqueName("Gemology");
  const category = uniqueName("Support");
  const title = proTitle("Répondre au mail");
  await signIn(page);
  await createClient(page, client, NEXXIA);
  await createCategory(page, category, NEXXIA);

  await openProList(page);
  const dialog = await openQuickAdd(page);
  await pickRef(page, dialog, "client", client);
  await pickRef(page, dialog, "category", category);
  await expect(
    dialog.getByRole("button", {
      name: t("tasks.quickAdd.context.menuLabel", { current: NEXXIA }),
    }),
  ).toBeVisible();
  await quickAddTitle(dialog).fill(title);
  const id = await submitQuickAdd(dialog);
  trackTask(id);

  // « Après Ajouter », même tiroir : client gardé, catégorie revenue à « Aucune » (rafale pour un même client).
  await expect(refChip(dialog, "client")).toHaveAttribute(
    "aria-label",
    t("tasks.quickAdd.client.menuLabel", { current: client }),
  );
  await expect(refChip(dialog, "category")).toHaveAttribute(
    "aria-label",
    t("tasks.quickAdd.category.menuLabel", {
      current: fr.tasks.quickAdd.category.none,
    }),
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Même résultat que par la syntaxe : la tâche porte « client » et « catégorie » dans sa légende.
  await page.goto("/tasks");
  const row = page.getByRole("listitem").filter({ has: taskLink(page, title) });
  await expect(row).toContainText(client);
  await expect(row).toContainText(category);

  // Côté Privé : choisir un client emmène la tâche côté Pro, avec le message.
  await switchSide(page, "private");
  const privateDialog = await openQuickAdd(page);
  await pickRef(page, privateDialog, "client", client);
  await expect(privateDialog.getByTestId("quick-add-notice")).toContainText(
    t("tasks.quickAdd.notice.proSpace", { space: NEXXIA }),
  );
  await page.keyboard.press("Escape");
  await expect(privateDialog).toBeHidden();
  expect(violations).toEqual([]);
});

test("scénario 7 : les filtres Client et Catégorie, dans la liste puis dans le tableau, suivent l'adresse", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const parent = uniqueName("HElo Cosmetics");
  const gemology = uniqueName("Gemology");
  const origine = uniqueName("Origine");
  const lumen = uniqueName("Lumen");
  const seo = uniqueName("SEO");
  const modifs = uniqueName("Modifs");
  await signIn(page);
  await createClient(page, parent, NEXXIA);
  await createClient(page, gemology, NEXXIA, parent);
  await createClient(page, origine, NEXXIA, parent);
  await createClient(page, lumen, NEXXIA);
  await createCategory(page, seo, NEXXIA);
  await createCategory(page, modifs, NEXXIA);

  await openProList(page);
  const forGemology = proTitle("Balises Gemology");
  const forOrigine = proTitle("Bandeau Origine");
  const forLumen = proTitle("Devis Lumen");
  const withoutClient = proTitle("Sans client");
  const ids = {
    gemology: await addProTask(page, forGemology, {
      client: gemology,
      category: seo,
    }),
    origine: await addProTask(page, forOrigine, {
      client: origine,
      category: modifs,
    }),
    lumen: await addProTask(page, forLumen, { client: lumen, category: seo }),
    none: await addProTask(page, withoutClient),
  };
  await openProList(page);

  // Le parent montre ses tâches et celles de ses marques.
  await chooseFilter(page, "client", nameRe(parent), parent);
  await expect(page).toHaveURL(/[?&]client=[0-9a-f-]{36}/);
  await expect(taskLink(page, forGemology)).toBeVisible();
  await expect(taskLink(page, forOrigine)).toBeVisible();
  await expect(taskLink(page, forLumen)).toHaveCount(0);
  await expect(taskLink(page, withoutClient)).toHaveCount(0);

  // Une marque ne montre qu'elle. Sur mobile, la puce du filtre actif porte son ×.
  await chooseFilter(page, "client", nameRe(gemology), gemology);
  await expect(taskLink(page, forGemology)).toBeVisible();
  await expect(taskLink(page, forOrigine)).toHaveCount(0);
  const chip = page.getByRole("button", {
    name: t("tasks.filters.remove", { name: gemology }),
  });
  if (isDesktop(page)) {
    await expect(chip).toBeHidden();
  } else {
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page).not.toHaveURL(/client=/);
    await expect(taskLink(page, forLumen)).toBeVisible();
  }

  // « Sans client » : la tâche sans client, aucune de celles qui en ont ; le filtre survit au rechargement.
  await chooseFilter(
    page,
    "client",
    fr.tasks.filters.client.none,
    fr.tasks.filters.client.none,
  );
  await expect(taskLink(page, withoutClient)).toBeVisible();
  await expect(taskLink(page, forGemology)).toHaveCount(0);
  await expect(taskLink(page, forLumen)).toHaveCount(0);
  await page.reload();
  await expect(filterTrigger(page, "client")).toHaveAttribute(
    "aria-label",
    t("tasks.filters.client.menuLabel", {
      current: fr.tasks.filters.client.none,
    }),
  );
  await expect(taskLink(page, withoutClient)).toBeVisible();
  await expect(taskLink(page, forLumen)).toHaveCount(0);

  // Tableau : filtre Catégorie, seules les cartes de cette catégorie restent.
  await setBoardPreferences(page, { view: "board", side: "pro" });
  await openBoard(page);
  await chooseFilter(
    page,
    "client",
    fr.tasks.filters.client.all,
    fr.tasks.filters.client.all,
  );
  await chooseFilter(page, "category", nameRe(seo), seo);
  await expect(boardCard(page, ids.gemology)).toBeAttached();
  await expect(boardCard(page, ids.lumen)).toBeAttached();
  await expect(boardCard(page, ids.origine)).toHaveCount(0);
  await expect(boardCard(page, ids.none)).toHaveCount(0);
  expect(violations).toEqual([]);
});

/** Cookies de côté et d'espace (`bmb_side`, `bmb_contexts_<côté>`) du navigateur. */
async function placeCookies(context: BrowserContext) {
  return Object.fromEntries(
    (await context.cookies())
      .filter((cookie) => /^bmb_(side|contexts_)/.test(cookie.name))
      .map((cookie) => [cookie.name, cookie.value]),
  );
}

test("une adresse filtrée ne lit ni n'écrit les cookies de côté et d'espace", async ({
  page,
  context,
}) => {
  const violations = await watchCspViolations(page);
  const client = uniqueName("Gemology");
  const category = uniqueName("SEO");
  await signIn(page);
  await createClient(page, client, NEXXIA);
  await createCategory(page, category, NEXXIA);
  await openProList(page);
  await addProTask(page, proTitle("Corriger les balises"), {
    client,
    category,
  });
  await openProList(page);
  await chooseFilter(page, "client", nameRe(client), client);
  await chooseFilter(page, "category", nameRe(category), category);
  const filtered = page.url();
  expect(filtered).toMatch(/client=[0-9a-f-]{36}/);
  expect(filtered).toMatch(/category=[0-9a-f-]{36}/);

  // Espions posés avant l'ouverture : écritures de `document.cookie` et en-têtes `Set-Cookie` des réponses.
  await page.addInitScript(() => {
    const native = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "cookie",
    );
    if (native === undefined) return;
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => native.get?.call(document) as string,
      set: (value: string) => {
        const writes = JSON.parse(
          sessionStorage.getItem("cookieWrites") ?? "[]",
        ) as string[];
        writes.push(String(value));
        sessionStorage.setItem("cookieWrites", JSON.stringify(writes));
        native.set?.call(document, value);
      },
    });
  });
  const headers: Promise<string | null>[] = [];
  page.on("response", (response) => {
    headers.push(response.headerValue("set-cookie").catch(() => null));
  });
  await page.goto("/dashboard");
  const before = await placeCookies(context);
  await page.evaluate(() => sessionStorage.removeItem("cookieWrites"));
  headers.length = 0;

  await page.goto(filtered);
  await expect(filterTrigger(page, "client")).toHaveAttribute(
    "aria-label",
    t("tasks.filters.client.menuLabel", { current: client }),
  );
  await expect(filterTrigger(page, "category")).toHaveAttribute(
    "aria-label",
    t("tasks.filters.category.menuLabel", { current: category }),
  );
  await page.waitForLoadState("networkidle");

  expect(await placeCookies(context)).toEqual(before);
  const writes = await page.evaluate(
    () =>
      JSON.parse(sessionStorage.getItem("cookieWrites") ?? "[]") as string[],
  );
  expect(writes.filter((w) => /^bmb_(side|contexts_)/.test(w))).toEqual([]);
  const setCookies = (await Promise.all(headers)).filter(
    (value): value is string => value !== null,
  );
  expect(
    setCookies.filter((value) => /bmb_(side|contexts_)/.test(value)),
  ).toEqual([]);
  expect(violations).toEqual([]);
});

test("l'adresse d'un client archivé ou inconnu affiche la liste sans filtre, sans erreur", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const client = uniqueName("Gemology");
  await signIn(page);
  await createClient(page, client, NEXXIA);
  await openProList(page);
  await chooseFilter(page, "client", nameRe(client), client);
  const archivedUrl = page.url();
  expect(archivedUrl).toMatch(/client=[0-9a-f-]{36}/);

  await openClients(page);
  await clientRow(page, client).click();
  const sheet = page.getByRole("dialog", { name: fr.clients.sheet.editTitle });
  await sheet
    .getByRole("button", { name: fr.clients.sheet.archive, exact: true })
    .click();
  await expect(sheet).toBeHidden();

  for (const url of [
    archivedUrl,
    "/tasks?client=00000000-0000-4000-8000-000000000000",
  ]) {
    await page.goto(url);
    await expect(
      page.getByRole("heading", { level: 1, name: fr.tasks.list.title }),
    ).toBeVisible();
    await expect(page.getByText(fr.tasks.list.error.title)).toHaveCount(0);
    await expect(page).not.toHaveURL(/client=/);
    await expect(filterTrigger(page, "client")).toHaveAttribute(
      "aria-label",
      t("tasks.filters.client.menuLabel", {
        current: fr.tasks.filters.client.all,
      }),
    );
  }
  expect(violations).toEqual([]);
});

test("@desktop scénario 9 : passer une tâche « client · catégorie » dans Trustup vide client et catégorie et le dit", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const client = uniqueName("Gemology");
  const category = uniqueName("SEO");
  await signIn(page);
  await createClient(page, client, NEXXIA);
  await createCategory(page, category, NEXXIA);
  await openProList(page);
  const id = await addProTask(page, proTitle("Corriger les balises"), {
    client,
    category,
  });

  await page.goto(`/tasks/${id}`);
  const detail = detailDialog(page);
  await expect(
    detail.getByRole("button", {
      name: t("tasks.quickAdd.client.menuLabel", { current: client }),
    }),
  ).toBeVisible();
  await detail
    .getByRole("button", {
      name: t("tasks.quickAdd.context.menuLabel", { current: NEXXIA }),
    })
    .click();
  await page.getByRole("menuitemradio", { name: TRUSTUP }).click();

  await expect(
    detail.getByRole("button", {
      name: t("tasks.quickAdd.context.menuLabel", { current: TRUSTUP }),
    }),
  ).toBeVisible();
  await expect(
    detail.getByRole("button", {
      name: t("tasks.quickAdd.client.menuLabel", {
        current: fr.tasks.quickAdd.client.none,
      }),
    }),
  ).toBeVisible();
  await expect(
    detail.getByRole("button", {
      name: t("tasks.quickAdd.category.menuLabel", {
        current: fr.tasks.quickAdd.category.none,
      }),
    }),
  ).toBeVisible();
  await expect(detail.getByTestId("detail-category-notice")).toContainText(
    t("tasks.quickAdd.notice.categoryRemoved", { space: NEXXIA }),
  );
  await expect(detail.getByTestId("detail-category-notice")).toContainText(
    t("tasks.quickAdd.notice.clientRemoved", { space: NEXXIA }),
  );
  expect(violations).toEqual([]);
});

// Dernier test du fichier : l'espace Trustup n'a aucune tâche (gotchas `todo-parente`, `effets-de-verre`) et
// aucune donnée active ne reste de ces parcours.
test("fin de fichier : l'espace Trustup est vide de tâches, aucune donnée active ne reste", async ({
  page,
  context,
}) => {
  await signIn(page);
  await openProList(page);
  await filterContext(page, TRUSTUP);
  await expect(page.getByText(fr.tasks.list.emptyFiltered)).toBeVisible();
  // Retour à « tous espaces » : la lecture de fin balaie aussi Nexxia (sinon une tâche Nexxia resterait invisible).
  await context.clearCookies({ name: "bmb_contexts_pro" });
  await expectNoActiveLeftovers(page);
});
