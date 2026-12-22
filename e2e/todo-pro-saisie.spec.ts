import { type Locator, type Page } from "@playwright/test";

import fr from "../messages/fr.json";
import { compactKey } from "../src/modules/core/name-key";
import { watchCspViolations } from "./csp";
import { expect, test } from "./fixtures";
import { signIn } from "./session";
import {
  filterContext,
  idFromHref,
  openQuickAdd,
  quickAddTitle,
  setBoardPreferences,
  submitQuickAdd,
  sweepTasks,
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
  proTitle,
  taskOrigin,
  trackClient,
  uniqueName,
} from "./todo-pro";

// Saisie rapide de la spec todo-pro : scénarios 2 (syntaxe), 4 (client inconnu, Échap ou bouton), 5 (créer le
// client depuis la saisie), 6 (palette) et 7, partie « Par client » (filtres : todo-pro-selecteurs).
// Les noms portent un suffixe unique : le jeton tapé est la forme compacte du nom entier (« @gemologye2e… »), ou
// la ligne se choisit dans le menu. Chaque test nettoie ses tâches (par leur titre, même après un échec), ses
// clients et ses catégories.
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

const titles: string[] = [];

/** Note le titre avant sa création : la tâche est mise à la corbeille en `afterEach`, quoi qu'il arrive. */
function track(title: string): string {
  titles.push(title);
  return title;
}

/** Tâches actives de ce titre (premier mot, puis le reste) : mises à la corbeille, renvoie leur nombre. */
function sweepTitle(page: Page, title: string): Promise<number> {
  const [lead, ...rest] = title.split(" ");
  return sweepTasks(page, lead!, rest.join(" "));
}

// Chaque titre est tenté, puis le reste (`cleanup`) : un échec n'abandonne pas les suivants.
test.afterEach(async ({ page }) => {
  const failures: unknown[] = [];
  const attempt = async (step: () => Promise<unknown>) => {
    try {
      await step();
    } catch (error) {
      failures.push(error);
    }
  };
  for (const title of titles.splice(0))
    await attempt(() => sweepTitle(page, title));
  await attempt(() => cleanup(page));
  if (failures.length > 0) throw failures[0];
});

const token = (sign: "@" | "#", name: string) => `${sign}${compactKey(name)}`;

async function openList(page: Page, side: "private" | "pro") {
  await page.goto("/tasks");
  await setBoardPreferences(page, { view: "list", side });
  await page.goto("/tasks");
  await expect(
    page.getByRole("heading", { level: 1, name: fr.tasks.list.title }),
  ).toBeVisible();
}

/** Puce posée en tête du champ (elle se retire au tap). */
function tokenChip(scope: Locator, field: "Client" | "Category", name: string) {
  return scope.getByRole("button", {
    name: t(`tasks.quickAdd.syntax.remove${field}`, { name }),
    exact: true,
  });
}

const row = (page: Page, title: string) =>
  page.getByRole("listitem").filter({ has: taskLink(page, title) });

test("@mobile scénario 2 : « @gem » puis « #se » depuis le côté Privé posent le client et la catégorie, la tâche passe en Pro et le client reste", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const parent = uniqueName("HElo Cosmetics");
  const client = uniqueName("Gemology");
  const category = uniqueName("SEO");
  const title = track(proTitle("Corriger les balises"));
  await signIn(page);
  await createClient(page, parent, NEXXIA);
  await createClient(page, client, NEXXIA, parent);
  await createCategory(page, category, NEXXIA);

  await openList(page, "private");
  await expect(
    page
      .getByRole("group", { name: fr.shell.side.label })
      .getByRole("button", { name: fr.shell.side.private }),
  ).toHaveAttribute("aria-pressed", "true");
  const dialog = await openQuickAdd(page);
  const field = quickAddTitle(dialog);
  await field.pressSequentially("@gem");
  const clientOption = dialog.getByRole("option", { name: nameRe(client) });
  await expect(clientOption).toContainText(parent);
  await clientOption.click();
  await expect(tokenChip(dialog, "Client", client)).toBeVisible();
  await expect(dialog.getByTestId("quick-add-notice")).toContainText(
    t("tasks.quickAdd.notice.proSpace", { space: NEXXIA }),
  );
  await expect(
    dialog.getByRole("button", {
      name: t("tasks.quickAdd.context.menuLabel", { current: NEXXIA }),
    }),
  ).toBeVisible();

  await field.pressSequentially("#se");
  await dialog.getByRole("option", { name: nameRe(category) }).click();
  await expect(tokenChip(dialog, "Category", category)).toBeVisible();
  await field.pressSequentially(title);
  await expect(field).toHaveValue(title);
  await submitQuickAdd(dialog);

  // Le client reste pour la tâche suivante, la catégorie est vidée.
  await expect(tokenChip(dialog, "Client", client)).toBeVisible();
  await expect(tokenChip(dialog, "Category", category)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await openList(page, "pro");
  await filterContext(page, NEXXIA);
  // L'enregistrement est fini avant de recharger : la liste relue vient du filtre Nexxia.
  const filter = page.getByRole("button", {
    name: new RegExp(`^${fr.shell.contexts.label}`),
  });
  await expect(filter).toHaveAttribute("aria-busy", "false");
  await page.reload();
  await expect(filter).toContainText(NEXXIA);
  await expect(row(page, title)).toContainText(client);
  await expect(row(page, title)).toContainText(category);
  expect(violations).toEqual([]);
});

/** « @gemolgy <titre> » envoyé : rien n'est créé, le message s'affiche. */
async function sendUnknownClient(
  page: Page,
  dialog: Locator,
  title: string,
  send: "Enter" | "button",
) {
  const field = quickAddTitle(dialog);
  await field.pressSequentially(title);
  if (send === "Enter") await field.press("Enter");
  else
    await dialog
      .getByRole("button", { name: fr.tasks.quickAdd.submit, exact: true })
      .click();
  await expect(dialog.getByTestId("quick-syntax-message")).toHaveText(
    t("tasks.quickAdd.syntax.unresolvedClient", { token: "@gemolgy" }),
  );
  await expect(dialog.getByTestId("quick-add-status")).toBeEmpty();
  await expect(field).toHaveValue(title);
  expect(await sweepTitle(page, title)).toBe(0);
}

/** La tâche existe avec « @gemolgy » dans son titre, sans le client. */
async function expectTextKept(page: Page, title: string, client: string) {
  await openList(page, "pro");
  await expect(row(page, title)).toBeVisible();
  await expect(row(page, title)).not.toContainText(client);
}

test("@desktop scénario 4 : un client inconnu bloque l'envoi ; corrigé il devient une puce, et Échap le garde comme texte", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const client = uniqueName("Gemology");
  const corrected = track(proTitle("Client corrigé"));
  // Si la correction échoue, la tâche peut naître avec le jeton dans son titre.
  track(`@gemolgy ${corrected}`);
  const kept = track(`@gemolgy ${proTitle("Client gardé")}`);
  await signIn(page);
  await createClient(page, client, NEXXIA);

  await openList(page, "pro");
  let dialog = await openQuickAdd(page);
  await sendUnknownClient(page, dialog, `@gemolgy ${corrected}`, "Enter");

  // Correction sur place : le jeton seul est sélectionné puis retapé, la ligne du menu pose la puce.
  const field = quickAddTitle(dialog);
  await field.evaluate(
    (input: HTMLInputElement, end) => input.setSelectionRange(0, end),
    "@gemolgy".length,
  );
  await field.pressSequentially(token("@", client));
  await expect(field).toHaveValue(`${token("@", client)} ${corrected}`);
  await dialog.getByRole("option", { name: nameRe(client) }).click();
  await expect(tokenChip(dialog, "Client", client)).toBeVisible();
  await expect(dialog.getByTestId("quick-syntax-message")).toHaveCount(0);
  await expect(field).toHaveValue(corrected);
  await submitQuickAdd(dialog);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Variante : Échap désarme le jeton sans fermer l'ajout rapide.
  dialog = await openQuickAdd(page);
  await sendUnknownClient(page, dialog, kept, "Enter");
  await quickAddTitle(dialog).press("Escape");
  await expect(dialog.getByTestId("quick-syntax-message")).toHaveCount(0);
  await expect(dialog.getByTestId("disarmed-token")).toHaveText("@gemolgy");
  await expect(dialog).toBeVisible();
  await submitQuickAdd(dialog);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await expectTextKept(page, kept, client);
  await expect(row(page, corrected)).toContainText(client);
  expect(violations).toEqual([]);
});

test("@mobile scénario 4 : sans touche Échap, « Garder « @gemolgy » comme texte » sous le message laisse créer la tâche", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const client = uniqueName("Gemology");
  const kept = track(`@gemolgy ${proTitle("Client gardé")}`);
  await signIn(page);
  await createClient(page, client, NEXXIA);

  await openList(page, "pro");
  const dialog = await openQuickAdd(page);
  await sendUnknownClient(page, dialog, kept, "button");
  const keep = dialog.getByRole("button", {
    name: t("tasks.quickAdd.syntax.keep", { token: "@gemolgy" }),
  });
  expect((await keep.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await keep.click();
  await expect(dialog.getByTestId("quick-syntax-message")).toHaveCount(0);
  await expect(dialog.getByTestId("disarmed-token")).toHaveText("@gemolgy");
  // Le clavier reste sur le champ.
  await expect(quickAddTitle(dialog)).toBeFocused();
  await submitQuickAdd(dialog);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await expectTextKept(page, kept, client);
  expect(violations).toEqual([]);
});

test("@mobile scénario 5 : « Créer le client » depuis la saisie pose la puce, le client est dans Réglages", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  // Sans espace : un jeton s'arrête à la première.
  const client = uniqueName("Lumen").replace(" ", "-");
  await signIn(page);

  await openList(page, "private");
  const dialog = await openQuickAdd(page);
  // Saisi en minuscules : le client créé prend sa majuscule.
  await quickAddTitle(dialog).pressSequentially(`@${client.toLowerCase()}`);
  trackClient(client);
  const create = dialog.getByRole("option", {
    name: t("tasks.quickAdd.syntax.createClient", { name: client }),
    exact: true,
  });
  // Jamais en surbrillance d'office : rien ne se crée sans un choix.
  await expect(create).toHaveAttribute("aria-selected", "false");
  await create.click();

  const step = dialog.getByTestId("quick-syntax-step");
  await expect(
    step
      .getByRole("group", { name: fr.tasks.quickAdd.syntax.space })
      .getByRole("button", { name: NEXXIA, exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await step
    .getByRole("button", {
      name: fr.tasks.quickAdd.syntax.confirm,
      exact: true,
    })
    .click();
  await expect(tokenChip(dialog, "Client", client)).toBeVisible();
  await expect(step).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await openClients(page);
  await expect(
    page
      .getByRole("region", { name: NEXXIA, exact: true })
      .getByRole("button", { name: nameRe(client) }),
  ).toBeVisible();
  await expect(clientRow(page, client)).toHaveCount(1);
  expect(violations).toEqual([]);
});

test("@desktop scénario 6 : la palette crée « Changer le bandeau » avec client et catégorie, origine palette", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const client = uniqueName("Origine");
  const category = uniqueName("Modifs site");
  const title = track(proTitle("Changer le bandeau"));
  await signIn(page);
  await createClient(page, client, NEXXIA);
  await createCategory(page, category, NEXXIA);

  await openList(page, "pro");
  const palette = page.getByRole("dialog", { name: fr.palette.title });
  // Avant l'hydratation, le raccourci ne répond pas : on le rejoue jusqu'à la réponse.
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(palette).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
  const search = palette.getByRole("combobox", { name: fr.palette.search });

  await search.pressSequentially(token("@", client));
  // La liste est lue : l'espace qui suit le nom exact pose la puce.
  await expect(
    palette.getByRole("option", {
      name: nameRe(t("palette.syntax.client", { name: client })),
    }),
  ).toBeVisible();
  await search.press("Space");
  await expect(tokenChip(palette, "Client", client)).toBeVisible();

  // « #modifs » n'est qu'un début de « Modifs site » : la ligne se choisit.
  await search.pressSequentially("#modifs");
  await palette
    .getByRole("option", {
      name: nameRe(t("palette.syntax.category", { name: category })),
    })
    .click();
  await expect(tokenChip(palette, "Category", category)).toBeVisible();
  await expect(palette).toBeVisible();
  await search.pressSequentially(title);

  const addTask = palette.getByRole("option", {
    name: nameRe(t("palette.commands.addTask", { title })),
  });
  await expect(addTask).toContainText(client);
  await expect(addTask).toContainText(category);
  await addTask.click();
  await expect(palette).toBeHidden();

  await openList(page, "pro");
  await expect(row(page, title)).toContainText(client);
  await expect(row(page, title)).toContainText(category);
  const id = idFromHref(await taskLink(page, title).getAttribute("href"));
  expect(await taskOrigin(page, id)).toBe("palette");
  expect(violations).toEqual([]);
});

test("@mobile scénario 7 : « Par client » range les marques sous leur parent, « Sans client » en dernier, et se garde au rechargement", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const parent = uniqueName("HElo Cosmetics");
  const gemology = uniqueName("Gemology");
  const origine = uniqueName("Origine");
  const lumen = uniqueName("Lumen");
  const forGemology = track(proTitle("Balises Gemology"));
  const forOrigine = track(proTitle("Bandeau Origine"));
  const forLumen = track(proTitle("Devis Lumen"));
  const withoutClient = track(proTitle("Sans client"));
  await signIn(page);
  await createClient(page, parent, NEXXIA);
  await createClient(page, gemology, NEXXIA, parent);
  await createClient(page, origine, NEXXIA, parent);
  await createClient(page, lumen, NEXXIA);
  await openList(page, "pro");
  await addProTask(page, forGemology, { client: gemology });
  await addProTask(page, forOrigine, { client: origine });
  await addProTask(page, forLumen, { client: lumen });
  await addProTask(page, withoutClient);
  await openList(page, "pro");

  const toggle = page.getByRole("switch", {
    name: fr.tasks.list.groupByClient,
  });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");

  const none = fr.tasks.filters.client.none;
  const section = (name: string) =>
    page.getByRole("region", { name, exact: true });
  const expectGroups = async () => {
    await expect(taskLink(section(parent), forGemology)).toBeVisible();
    await expect(taskLink(section(parent), forOrigine)).toBeVisible();
    await expect(taskLink(section(lumen), forLumen)).toBeVisible();
    await expect(taskLink(section(none), withoutClient)).toBeVisible();
    // Le titre porte le parent ; la marque reste écrite sur sa ligne.
    await expect(row(page, forGemology)).toContainText(gemology);
    await expect(row(page, forLumen)).not.toContainText(lumen);
    await expect(section(gemology)).toHaveCount(0);
    // Ordre relatif : d'autres tâches du compte peuvent ajouter des sections.
    const headings = await page
      .getByRole("main")
      .getByRole("heading", { level: 2 })
      .allTextContents();
    expect(headings.indexOf(parent)).toBeGreaterThanOrEqual(0);
    expect(headings.indexOf(parent)).toBeLessThan(headings.indexOf(lumen));
    expect(headings.at(-1)).toBe(none);
  };
  await expectGroups();

  // L'enregistrement est fini avant de recharger.
  await expect(toggle).toHaveAttribute("aria-busy", "false");
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expectGroups();

  // Une section se replie par son titre.
  const heading = section(parent).getByRole("button", {
    name: parent,
    exact: true,
  });
  await heading.click();
  await expect(heading).toHaveAttribute("aria-expanded", "false");
  await expect(taskLink(page, forGemology)).toBeHidden();
  expect(violations).toEqual([]);
});

test("@mobile un nom de client long n'élargit pas la liste à 390 px", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  // Environ 70 caractères avec le suffixe (80 au plus pour un client).
  const client = uniqueName(
    "Association des commerçants indépendants de Liège",
  );
  const title = track(proTitle("Nom de client long"));
  await signIn(page);
  await createClient(page, client, NEXXIA);
  await openList(page, "pro");
  await addProTask(page, title, { client });

  await openList(page, "pro");
  await expect(row(page, title)).toContainText(client);
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  // Une page élargie agrandit aussi la fenêtre de mise en page sur mobile.
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(violations).toEqual([]);
});

// Dernier test du fichier : aucune donnée active ne reste de ces parcours (les archivés restent, c'est voulu).
test("fin de fichier : aucune tâche, aucun client ni aucune catégorie actifs ne restent", async ({
  page,
}) => {
  await signIn(page);
  expect(await sweepTasks(page, "@gemolgy")).toBe(0);
  await expectNoActiveLeftovers(page);
});
