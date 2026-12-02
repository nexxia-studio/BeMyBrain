import { expect, type Page, test } from "@playwright/test";

import fr from "../messages/fr.json";
import { signIn } from "./session";
import {
  addSubtask,
  boardCard,
  boardColumn,
  detailDialog,
  openBoard,
  openQuickAdd,
  pickDueDate,
  quickAddTitle,
  setTaskPriority,
  submitQuickAdd,
  trashTasks,
  uniqueTitle,
  userDay,
} from "./todo";
import {
  PREFIX,
  STATUS,
  BOARD,
  created,
  start,
  make,
  isWide,
  overlay,
  boardOf,
  inColumn,
  orderOf,
  tabTo,
  saved,
  bandSaved,
  showColumn,
  grabPoint,
  dragWithMouse,
  mouseToColumn,
  chooseTab,
  fingerOnto,
  moveTo,
  keyUnstartedColumn,
  reloadBoard,
  twoFrames,
  pixelsAt,
  pixelsIn,
  strongest,
} from "./todo-kanban-shared";

// Tableau de `/tasks` (spec todo-kanban, scénarios 1 à 5 et 7, tâche 21 du plan), sur de vraies tâches.
// Compte e2e partagé : chaque test crée ses tâches (titre unique, préfixe `KBe2e`), ne vise que ses cartes (par
// identifiant), n'utilise aucune échéance passée (rien « en retard » laissé derrière, BRAIN-52) et met tout à la
// corbeille à la fin, même en échec ; les restes d'un parcours interrompu sont balayés une fois au départ.
// Vue Tableau et options posées en cookies (`setBoardPreferences`), jamais par l'interface, sauf quand
// l'interface est le sujet du test.
// Après un dépôt, l'enregistrement est attendu (réponse de l'action `tasks.move`) avant tout rechargement : un
// `page.reload()` lancé trop tôt relirait le tableau d'avant.
// Gestes tactiles : vrais événements tactiles par le protocole Chromium (`Input.dispatchTouchEvent`), comme
// l'ancienne démo (retirée) ; projet mobile en local = Chromium avec l'émulation iPhone.
// Reprend aussi, sur le tableau réel, l'intention des e2e de la démo (retirée à la tâche 27) : tableau immobile
// pendant un glisser (D4), tap contre appui long (D5), curseur, survol et empreinte (D6), onglet visé.
// Partie 1 sur 2 (BRAIN-103) : scénarios 1 à 7, vue, givre, légende. Aides communes : `todo-kanban-shared.ts`.
test.use({ locale: "fr-FR" });
// Chaque test crée ses tâches par l'interface et les met à la corbeille à la fin : jusqu'à 31 s mesurées pour le
// plus long (sous-tâches, options, rechargements), au-delà du délai par défaut de 30 s ; 60 s laissent de la marge
// sans masquer un test qui dérive.
test.describe.configure({ timeout: 60_000 });
// BRAIN-102 : quatre tests de ce fichier échouent à chaque tentative ; avec les nouvelles tentatives de la suite
// complète, la part dépassait le délai du job. Pas de nouvelle tentative ici. À RETIRER (cette ligne) quand BRAIN-102
// est réglé.
test.describe.configure({ retries: 0 });

test.beforeEach(async () => {
  created.length = 0;
});

test.afterEach(async ({ page, context }) => {
  // Geste interrompu par un échec : bouton relâché, réseau rétabli, avant le ménage.
  await page.mouse.up().catch(() => {});
  await context.setOffline(false);
  if (created.length > 0) await trashTasks(page, created);
});

// ---------- Scénario 1 : faire avancer une tâche

test("@smoke scénario 1 : une carte déposée de « À faire » dans « En cours » (souris au milieu de la colonne, doigt sur l'onglet) y est encore après rechargement", async ({
  page,
}) => {
  const messages = await start(page);
  const task = await make(page, "Avancer");
  if (!isWide(page)) await chooseTab(page, "unstarted");

  await moveTo(page, task, "started");

  await expect(inColumn(page, "unstarted", task)).toHaveCount(0);
  await reloadBoard(page);
  await expect(inColumn(page, "started", task)).toBeAttached();
  await expect(inColumn(page, "unstarted", task)).toHaveCount(0);
  expect(messages).toEqual([]);
});

// ---------- Scénario 2 : ranger une colonne

// Quarantaine (BRAIN-102) : ce test échoue dans les parts de la suite complète (carte non saisie, ajout de
// sous-tâche > 15 s, élément sans boîte : une cause différente à chaque essai) ; il passe seul mais dure 76 à 86 s
// pour un délai de 60 s. Corps inchangé ; à rétablir en `test(` quand BRAIN-102 est réglé.
test.fixme("scénario 2 : trois cartes réordonnées dans « À faire », dont une sous-tâche, gardent leur ordre au rechargement et quand les sous-tâches sont masquées puis réaffichées", async ({
  page,
}) => {
  const messages = await start(page);
  await keyUnstartedColumn(page);
  const first = await make(page, "Ranger un");
  const second = await make(page, "Ranger deux");
  const parent = await make(page, "Ranger parente");
  const subtask = await addSubtask(
    page,
    parent,
    uniqueTitle(`${PREFIX} Ranger sous-tâche`),
  );
  created.push(subtask);
  await openBoard(page);
  if (!isWide(page)) await chooseTab(page, "unstarted");
  // Arrivées en tête de colonne : la dernière créée est en haut.
  const mine = [first, second, subtask];
  expect(await orderOf(page, "unstarted", mine)).toEqual([
    subtask,
    second,
    first,
  ]);

  // « Ranger un » remonte sur la sous-tâche (il prend sa place), puis la sous-tâche descend sur « Ranger deux ».
  for (const [moved, onto] of [
    [first, subtask],
    [subtask, second],
  ]) {
    await saved(page, async () => {
      if (isWide(page)) {
        await dragWithMouse(
          page,
          await grabPoint(page, moved),
          await grabPoint(page, onto),
        );
      } else {
        await fingerOnto(page, moved, onto);
      }
    });
  }
  const arranged = await orderOf(page, "unstarted", mine);
  expect(arranged).toEqual([first, second, subtask]);

  await reloadBoard(page);
  if (!isWide(page)) await chooseTab(page, "unstarted");
  expect(await orderOf(page, "unstarted", mine)).toEqual(arranged);

  const subtasks = page.getByRole("switch", {
    name: BOARD.options.subtasks,
    exact: true,
  });
  await subtasks.click();
  await expect(boardCard(page, subtask)).toHaveCount(0);
  expect(await orderOf(page, "unstarted", mine)).toEqual([first, second]);
  await subtasks.click();
  await expect(boardCard(page, subtask)).toBeAttached();
  expect(await orderOf(page, "unstarted", mine)).toEqual(arranged);
  expect(messages).toEqual([]);
});

test("scénario 2, filtre d'espace (côté Pro) : l'ordre rangé est gardé avec l'espace filtré puis tous les espaces", async ({
  page,
}) => {
  const messages = await start(page, { side: "pro" });
  await keyUnstartedColumn(page);
  const space = await spaceName(page);
  const lower = await makeInSpace(page, "Filtre bas");
  const upper = await makeInSpace(page, "Filtre haut");
  const other = await make(page, "Filtre sans espace");
  if (!isWide(page)) await chooseTab(page, "unstarted");
  expect(await orderOf(page, "unstarted", [lower, upper, other])).toEqual([
    other,
    upper,
    lower,
  ]);

  // « Filtre bas » remonte en tête de ses cartes.
  await saved(page, async () => {
    if (isWide(page)) {
      await dragWithMouse(
        page,
        await grabPoint(page, lower),
        await grabPoint(page, other),
      );
    } else {
      await fingerOnto(page, lower, other);
    }
  });
  expect(await orderOf(page, "unstarted", [lower, upper, other])).toEqual([
    lower,
    other,
    upper,
  ]);

  await filterSpace(page, space);
  await expect(boardCard(page, other)).toHaveCount(0);
  expect(await orderOf(page, "unstarted", [lower, upper])).toEqual([
    lower,
    upper,
  ]);
  await filterSpace(page, null);
  await expect(boardCard(page, other)).toBeAttached();
  expect(await orderOf(page, "unstarted", [lower, upper, other])).toEqual([
    lower,
    other,
    upper,
  ]);
  expect(messages).toEqual([]);
});

/** Nom du premier espace du côté actif, lu dans la pastille « Espace » de l'ajout rapide. */
async function spaceName(page: Page): Promise<string> {
  const dialog = await openQuickAdd(page);
  await dialog
    .getByRole("button", {
      name: new RegExp(`^${fr.tasks.quickAdd.context.label}`),
    })
    .click();
  const name = await page.getByRole("menuitemradio").nth(1).innerText();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  return name.trim();
}

/** Crée une tâche dans le premier espace du côté actif, échéance et priorité facultatives. */
async function makeInSpace(
  page: Page,
  name: string,
  due?: string,
): Promise<string> {
  const dialog = await openQuickAdd(page);
  await quickAddTitle(dialog).fill(uniqueTitle(`${PREFIX} ${name}`));
  await dialog
    .getByRole("button", {
      name: new RegExp(`^${fr.tasks.quickAdd.context.label}`),
    })
    .click();
  await page.getByRole("menuitemradio").nth(1).click();
  if (due !== undefined) await pickDueDate(page, dialog, due);
  const id = await submitQuickAdd(dialog);
  created.push(id);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(boardCard(page, id)).toBeAttached();
  return id;
}

/** Filtre d'espace du côté actif : un espace par son nom, ou tous (`null`). */
async function filterSpace(page: Page, name: string | null): Promise<void> {
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    const group = page
      .getByRole("navigation", { name: fr.shell.navigation })
      .getByRole("group", { name: fr.shell.contexts.label });
    const button =
      name === null
        ? group.getByRole("button").first()
        : group.getByRole("button", { name });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    return;
  }
  await page
    .getByRole("button", { name: new RegExp(`^${fr.shell.contexts.label}`) })
    .click();
  const items = page.getByRole("menuitemradio");
  await (
    name === null ? items.first() : items.filter({ hasText: name })
  ).click();
}

// ---------- Scénario 3 : terminer et annuler

test("@desktop scénario 3 : dépôt dans Terminée (carte en tête, compteur de la parente à jour sans recharger), dépôt sur le bandeau Annulée, bandeau déplié, carte ouverte puis ramenée dans « À faire », état du bandeau gardé", async ({
  page,
}) => {
  const messages = await start(page);
  const parent = await make(page, "Finir parente");
  const subtask = await addSubtask(
    page,
    parent,
    uniqueTitle(`${PREFIX} Finir sous-tâche`),
  );
  created.push(subtask);
  await openBoard(page);
  const dropped = await make(page, "Annuler");
  const counter = boardCard(page, parent).locator("[data-card-legend]");
  await expect(counter).toContainText("0/1");

  await moveTo(page, subtask, "completed");

  // En tête de Terminée ; et le compteur de la parente vient du rendu serveur qui suit la réussite.
  await expect(
    boardColumn(page, "completed").locator("[data-board-card]").first(),
  ).toHaveAttribute("data-board-card", subtask);
  await expect(counter).toContainText("1/1");

  const band = boardColumn(page, "canceled");
  const toggle = band.locator("[data-board-header]").getByRole("button");
  const count = async () =>
    Number((await toggle.getAttribute("aria-label"))!.replace(/\D/g, ""));
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const before = await count();

  await saved(page, () => mouseToColumn(page, dropped, "canceled"));

  await expect.poll(count).toBe(before + 1);
  await expect(inColumn(page, "unstarted", dropped)).toHaveCount(0);

  await bandSaved(page, () => toggle.click());
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(inColumn(page, "canceled", dropped)).toBeVisible();
  await reloadBoard(page);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");

  // La carte annulée s'ouvre comme ailleurs.
  await showColumn(page, "canceled");
  await boardCard(page, dropped).click();
  await expect(detailDialog(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/tasks/${dropped}$`));
  await detailDialog(page)
    .getByRole("button", { name: fr.tasks.detail.close })
    .click();
  await expect(detailDialog(page)).toHaveCount(0);

  // Colonne dépliée, cible de dépôt comme les autres : retour dans « À faire ».
  await moveTo(page, dropped, "unstarted");

  await bandSaved(page, () => toggle.click());
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await reloadBoard(page);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(inColumn(page, "unstarted", dropped)).toBeAttached();
  expect(messages).toEqual([]);
});

test("@mobile scénario 3 : dépôt au doigt sur l'onglet Terminée (carte en tête) puis sur l'onglet Annulée, un onglet comme les autres ; la carte annulée s'ouvre et revient dans « À faire »", async ({
  page,
}) => {
  const messages = await start(page);
  const done = await make(page, "Finir");
  const dropped = await make(page, "Annuler");
  await chooseTab(page, "unstarted");

  await moveTo(page, done, "completed");
  await chooseTab(page, "unstarted");
  await moveTo(page, dropped, "canceled");

  await chooseTab(page, "completed");
  await expect(
    boardColumn(page, "completed").locator("[data-board-card]").first(),
  ).toHaveAttribute("data-board-card", done);
  await chooseTab(page, "canceled");
  await expect(inColumn(page, "canceled", dropped)).toBeVisible();
  // Sous 768 px : ni bandeau ni bouton.
  await expect(
    boardColumn(page, "canceled").locator("[data-board-header]"),
  ).toBeHidden();

  await boardCard(page, dropped).tap();
  await expect(detailDialog(page)).toBeVisible();
  await detailDialog(page)
    .getByRole("button", { name: fr.tasks.detail.close })
    .click();
  await expect(detailDialog(page)).toHaveCount(0);

  await moveTo(page, dropped, "unstarted");
  await reloadBoard(page);
  await expect(inColumn(page, "unstarted", dropped)).toBeAttached();
  await expect(inColumn(page, "completed", done)).toBeAttached();
  expect(messages).toEqual([]);
});

// ---------- Scénario 4 : échec d'enregistrement

test("@desktop scénario 4 : réseau coupé, la carte déposée revient avec « Déplacement non enregistré. » ; réseau rétabli, Réessayer la déplace", async ({
  page,
  context,
}) => {
  await start(page);
  const task = await make(page, "Échec");
  const bubble = page.getByRole("alert").getByText(BOARD.moveFailed);

  await context.setOffline(true);
  await mouseToColumn(page, task, "started");

  await expect(bubble).toBeVisible();
  await expect(inColumn(page, "unstarted", task)).toBeAttached();
  await expect(inColumn(page, "started", task)).toHaveCount(0);

  await context.setOffline(false);
  await saved(page, () =>
    page.getByRole("button", { name: BOARD.retry }).click(),
  );

  await expect(inColumn(page, "started", task)).toBeAttached();
  await expect(bubble).toHaveCount(0);
  await reloadBoard(page);
  await expect(inColumn(page, "started", task)).toBeAttached();
});

test("@desktop scénario 4, dépôt refait à la main : après un échec vers Terminée et la bulle effacée, le même dépôt est enregistré", async ({
  page,
  context,
}) => {
  await start(page);
  const task = await make(page, "Échec Terminée");
  const bubble = page.getByRole("alert").getByText(BOARD.moveFailed);

  await context.setOffline(true);
  await mouseToColumn(page, task, "completed");
  await expect(bubble).toBeVisible();
  // La bulle s'efface seule (5 s).
  await expect(bubble).toHaveCount(0, { timeout: 10_000 });
  await expect(inColumn(page, "unstarted", task)).toBeAttached();
  await context.setOffline(false);

  await boardOf(page).evaluate((board) => (board.scrollLeft = 0));
  await moveTo(page, task, "completed");

  await expect(bubble).toHaveCount(0);
  await reloadBoard(page);
  await expect(inColumn(page, "completed", task)).toBeAttached();
});

// ---------- Scénario 5 : clavier

test("@desktop scénario 5 : au clavier, Espace saisit, flèche droite déplace, Espace dépose ; Entrée ouvre le détail, Échap le ferme et rend le focus à la carte ; Entrée déplie le bandeau Annulée", async ({
  page,
}) => {
  const messages = await start(page);
  const task = await make(page, "Clavier");
  const target = boardCard(page, task);
  // Une carte = un arrêt de tabulation : vraie tabulation depuis le haut de la page jusqu'à la carte.
  await expect(target).toHaveAttribute("tabindex", "0");
  await tabTo(page, target);

  // Chaque touche attend l'annonce de la précédente : le capteur clavier s'arme après la saisie.
  const announced = page.locator('[id^="DndLiveRegion-"]');
  await saved(page, async () => {
    await page.keyboard.press("Space");
    await expect(overlay(page)).toBeVisible();
    await expect(announced).toContainText(STATUS.unstarted);
    // BRAIN-64 : juste après la saisie, une flèche est sans effet. Mesuré le 2026-11-27 sur `next start` : aucun
    // signal visible ne la rend fiable (annonce de la saisie, fin des animations de la copie à ~300 ms, 1 s
    // d'attente : une frappe isolée reste sans effet) ; des frappes rapprochées (25 ms) finissent par agir
    // après ~150 à 300 ms, des frappes espacées de 1,5 s après la deuxième ou troisième. Une seule frappe
    // après un signal borné n'est donc pas possible aujourd'hui : frappe rejouée jusqu'à l'annonce de la
    // colonne voisine, bornée par le délai du test. À resserrer quand BRAIN-64 est réglé.
    await expect(async () => {
      await page.keyboard.press("ArrowRight");
      await expect(announced).toContainText(STATUS.started, { timeout: 1500 });
    }).toPass();
    await page.keyboard.press("Space");
    await expect(overlay(page)).toHaveCount(0);
  });
  await expect(inColumn(page, "started", task)).toBeAttached();

  await tabTo(page, boardCard(page, task));
  await page.keyboard.press("Enter");
  await expect(detailDialog(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/tasks/${task}$`));
  await page.keyboard.press("Escape");
  await expect(detailDialog(page)).toHaveCount(0);
  await expect(boardCard(page, task)).toBeFocused();

  const toggle = boardColumn(page, "canceled")
    .locator("[data-board-header]")
    .getByRole("button");
  await tabTo(page, toggle);
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).toHaveAttribute(
    "aria-label",
    new RegExp(`^${STATUS.canceled}, .*, replier$`),
  );
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(messages).toEqual([]);
});

test("@desktop bandeau Annulée déplié puis rechargement immédiat, sans attendre l'enregistrement : l'état déplié est gardé", async ({
  page,
}) => {
  const messages = await start(page);
  const toggle = () =>
    boardColumn(page, "canceled")
      .locator("[data-board-header]")
      .getByRole("button");
  await expect(toggle()).toHaveAttribute("aria-expanded", "false");

  await toggle().click();
  await page.reload();

  await expect(toggle()).toHaveAttribute("aria-expanded", "true");
  await bandSaved(page, () => toggle().click());
  await expect(toggle()).toHaveAttribute("aria-expanded", "false");
  expect(messages).toEqual([]);
});

// ---------- Scénario 7 : sous-tâches sur le tableau

test("scénario 7 : deux sous-tâches d'une parente Haute naissent en Haute, en cartes avec le titre de la parente ; terminée puis masquée, l'une quitte Terminée ; « Sous-tâches » éteint, il reste la parente à 1/2 ; options gardées au rechargement", async ({
  page,
}) => {
  const messages = await start(page);
  const parent = await make(page, "Parente");
  await setTaskPriority(page, parent, "2");
  const one = await addSubtask(page, parent, uniqueTitle(`${PREFIX} Fille un`));
  const two = await addSubtask(
    page,
    parent,
    uniqueTitle(`${PREFIX} Fille deux`),
  );
  created.push(one, two);
  await openBoard(page);
  if (!isWide(page)) await chooseTab(page, "unstarted");
  const high = fr.tasks.list.priority["2"];

  for (const subtask of [one, two]) {
    const subtaskCard = inColumn(page, "unstarted", subtask);
    await expect(subtaskCard).toBeVisible();
    await expect(subtaskCard.locator("[data-card-legend]")).toContainText(
      `${PREFIX} Parente`,
    );
    await expect(subtaskCard.getByText(high, { exact: true })).toBeAttached();
  }

  await moveTo(page, one, "completed");
  if (!isWide(page)) await chooseTab(page, "unstarted");
  const legend = boardCard(page, parent).locator("[data-card-legend]");
  // Sans recharger : le compteur de la parente vient du rendu serveur qui suit la réussite.
  await expect(legend).toContainText("1/2");

  const hideDone = page.getByRole("switch", {
    name: BOARD.options.hideDoneSubtasks,
  });
  const subtasks = page.getByRole("switch", {
    name: BOARD.options.subtasks,
    exact: true,
  });
  await hideDone.click();
  await expect(boardCard(page, one)).toHaveCount(0);
  await expect(boardCard(page, two)).toBeAttached();

  await subtasks.click();
  await expect(boardCard(page, two)).toHaveCount(0);
  await expect(boardCard(page, parent)).toBeAttached();
  await expect(legend).toContainText("1/2");
  await expect(hideDone).toBeDisabled();

  await reloadBoard(page);
  await expect(subtasks).toHaveAttribute("aria-checked", "false");
  await expect(hideDone).toHaveAttribute("aria-checked", "true");
  await expect(boardCard(page, two)).toHaveCount(0);
  await expect(boardCard(page, parent)).toBeAttached();
  expect(messages).toEqual([]);
});

// ---------- Deux dépôts rapides, session expirée

test("@desktop deux dépôts rapides sans attendre : aucune carte ne recule pendant l'enregistrement, et l'état rechargé est celui affiché", async ({
  page,
}) => {
  const messages = await start(page);
  const one = await make(page, "Rapide un");
  const two = await make(page, "Rapide deux");
  // Sonde posée avant le premier dépôt : tâche visée par chaque requête `tasks.move`, dans l'ordre d'envoi.
  const sent: string[] = [];
  page.on("request", (request) => {
    const body = request.postData() ?? "";
    if (request.method() !== "POST" || !body.includes('"tasks.move"')) return;
    sent.push(body.includes(one) ? "one" : body.includes(two) ? "two" : "?");
  });

  await mouseToColumn(page, one, "started");
  await mouseToColumn(page, two, "backlog");
  // Colonne de chaque carte, relevée à chaque image pendant une seconde.
  const seen = await page.evaluate(
    ([a, b]) =>
      new Promise<string[]>((resolve) => {
        const where = (id: string) =>
          document
            .querySelector(`[data-board-card="${id}"]`)
            ?.closest("[data-board-column]")
            ?.getAttribute("data-board-column") ?? "absente";
        const samples = new Set<string>();
        const start = performance.now();
        const frame = () => {
          samples.add(`${where(a)} ${where(b)}`);
          if (performance.now() - start < 1000) requestAnimationFrame(frame);
          else resolve([...samples]);
        };
        requestAnimationFrame(frame);
      }),
    [one, two],
  );

  expect(seen).toEqual(["started backlog"]);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  expect(sent).toEqual(["one", "two"]);
  await expect(inColumn(page, "started", one)).toBeAttached();
  await expect(inColumn(page, "backlog", two)).toBeAttached();
  await reloadBoard(page);
  await expect(inColumn(page, "started", one)).toBeAttached();
  await expect(inColumn(page, "backlog", two)).toBeAttached();
  expect(messages).toEqual([]);
});

test("@desktop session expirée pendant un dépôt : arrivée sur /login, sans bulle « Déplacement non enregistré. » et sans boucle", async ({
  page,
  context,
}) => {
  await start(page);
  const task = await make(page, "Session");
  try {
    // Plus aucune requête en vol : une réponse arrivée après coup reposerait le cookie de session.
    await page.waitForLoadState("networkidle");
    await context.clearCookies();
    expect(
      (await context.cookies()).filter((cookie) =>
        cookie.name.includes("neon-auth"),
      ),
    ).toEqual([]);
    await mouseToColumn(page, task, "started");

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByLabel(fr.auth.login.email)).toBeVisible();
    await expect(page.getByText(BOARD.moveFailed)).toHaveCount(0);

    // Pas de boucle : l'adresse reste /login après deux images, toujours sans bulle. Le tableau que le retour
    // arrière réaffiche ensuite est une décision produit (à relire par le security-auditor) : non asserté.
    await twoFrames(page);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText(BOARD.moveFailed)).toHaveCount(0);
  } finally {
    // Session rendue pour le ménage de fin de test.
    await signIn(page);
  }
});

// ---------- Vue, « Tout voir », givre

test("bascule de vue : « Terminées » absent en vue Tableau, présent en vue Liste, et la vue choisie est gardée au rechargement", async ({
  page,
}) => {
  const messages = await start(page);
  const completed = page.getByRole("switch", {
    name: fr.tasks.list.completedToggle,
    exact: true,
  });
  const view = page.getByRole("group", { name: fr.tasks.view.label });
  await expect(completed).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: BOARD.options.label }),
  ).toBeVisible();

  await view.getByRole("button", { name: fr.tasks.view.list }).click();

  await expect(completed).toBeVisible();
  await expect(boardColumn(page, "unstarted")).toHaveCount(0);
  await page.reload();
  await expect(completed).toBeVisible();

  await view.getByRole("button", { name: fr.tasks.view.board }).click();
  await expect(boardColumn(page, "unstarted")).toBeAttached();
  await expect(completed).toHaveCount(0);
  expect(messages).toEqual([]);
});

test("givre de chargement : celui de la vue mémorisée, colonne et barre d'onglets à la place du contenu", async ({
  page,
  browser,
  baseURL,
}) => {
  await start(page);
  // Un compte e2e neuf n'a aucune tâche : le tableau affiche alors son message d'état vide au-dessus des colonnes,
  // que le givre ne porte pas à dessein. Le givre est celui d'un tableau rempli : une carte suffit.
  await make(page, "Givre");
  await openBoard(page);
  const shown = (scope: Page, selector: string) =>
    scope.locator(selector).evaluateAll((all) => {
      const first = all.find((el) => el.getBoundingClientRect().width > 0);
      if (!first) return null;
      const rect = first.getBoundingClientRect();
      return [rect.x, rect.y, rect.width].map((value) => Math.round(value));
    });
  const content = {
    column: await shown(page, "[data-board-column]"),
    tabs: await shown(page, '[role="tablist"]'),
  };
  // Sans JavaScript, le contenu diffusé ne remplace jamais le chargement : le givre reste affiché, mesurable.
  const still = await browser.newContext({
    storageState: await page.context().storageState(),
    javaScriptEnabled: false,
    locale: "fr-FR",
    baseURL,
    viewport: page.viewportSize(),
  });
  try {
    const frozen = await still.newPage();
    await frozen.goto("/tasks");
    await expect(frozen.getByTestId("tasks-board-frost")).toBeVisible();
    await expect(frozen.getByTestId("tasks-frost")).toHaveCount(0);
    expect({
      column: await shown(frozen, '[data-testid="tasks-board-frost-column"]'),
      tabs: await shown(frozen, '[data-testid="tasks-board-frost-tablist"]'),
    }).toEqual(content);

    await still.addCookies([
      { name: "bmb_tasks_view", value: "list", url: baseURL! },
    ]);
    await frozen.goto("/tasks");
    await expect(frozen.getByTestId("tasks-frost")).toBeVisible();
    await expect(frozen.getByTestId("tasks-board-frost")).toHaveCount(0);
  } finally {
    await still.close();
  }
});

// « Tout voir » (au-delà de 20 tâches terminées : lien, `?done=all`, requête gardée à l'ouverture et à la fermeture
// du détail) n'est plus joué ici : il exige plus de 20 tâches terminées permanentes sur le compte e2e, et les
// créer par l'interface (21 ajouts, 21 passages en Terminée, corbeille) alourdirait et polluerait la suite.
// Renvoyé à /qa todo-kanban.
test("Terminée : 20 cartes au plus, « ?done=1 » n'y change rien", async ({
  page,
}) => {
  const messages = await start(page);
  await openBoard(page, "?done=1");
  if (!isWide(page)) await chooseTab(page, "completed");
  const cards = boardColumn(page, "completed").locator("[data-board-card]");
  expect(await cards.count()).toBeLessThanOrEqual(20);
  await expect(page.getByRole("link", { name: /^Voir les 20/ })).toHaveCount(0);
  expect(messages).toEqual([]);
});

test("@desktop carte réelle terminée : légende sans couleur et lisible, textes à 4,5:1 au moins, icône de priorité à 3:1 au moins", async ({
  page,
}) => {
  await start(page, { side: "pro" });
  const space = await spaceName(page);
  const task = await makeInSpace(page, "Contraste", userDay(6));
  await setTaskPriority(page, task, "1");
  await openBoard(page);
  await moveTo(page, task, "completed");
  // Pointeur écarté : pas de survol sur la carte mesurée.
  await page.mouse.move(5, 5);
  const legend = boardCard(page, task).locator("[data-card-legend]");
  const chip = legend.getByText(space, { exact: true });
  const badge = legend
    .getByText(fr.tasks.list.priority["1"], { exact: true })
    .locator("..");
  const date = legend.locator("span").filter({ hasText: /^\d{1,2} \S+$/ });
  await expect(chip).toBeVisible();
  await expect(badge).toBeVisible();
  await expect(date).toBeVisible();
  const chipBox = (await chip.boundingBox())!;
  const badgeBox = (await badge.boundingBox())!;
  const dateBox = (await date.boundingBox())!;

  // Fonds lus hors du texte : marge gauche de la pastille, haut du badge, carte juste à gauche de la date.
  const [chipFill, badgeFill, cardFill] = await pixelsAt(page, [
    {
      x: Math.round(chipBox.x + 5),
      y: Math.round(chipBox.y + chipBox.height / 2),
    },
    {
      x: Math.round(badgeBox.x + badgeBox.width / 2),
      y: Math.round(badgeBox.y + 1),
    },
    {
      x: Math.round(dateBox.x - 3),
      y: Math.round(dateBox.y + dateBox.height / 2),
    },
  ]);
  const everything = [
    ...(await pixelsIn(page, chip)),
    ...(await pixelsIn(page, badge)),
    ...(await pixelsIn(page, date)),
  ];

  // Sans couleur : chaque pixel de la légende est un gris (canaux égaux, à l'arrondi près).
  expect(
    everything.filter(([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) > 2),
  ).toEqual([]);
  expect(
    strongest(await pixelsIn(page, chip, 2), chipFill),
  ).toBeGreaterThanOrEqual(4.5);
  expect(
    strongest(await pixelsIn(page, date), cardFill),
  ).toBeGreaterThanOrEqual(4.5);
  expect(
    strongest(await pixelsIn(page, badge, 2), badgeFill),
  ).toBeGreaterThanOrEqual(3);
});

test("carte réelle « priorité seule » : même hauteur qu'une carte sans priorité (titre d'une ligne comme de deux), le badge ne dépasse pas la première ligne du titre", async ({
  page,
}) => {
  await start(page, { side: "private" });
  const shortPlain = await make(page, "A");
  const shortHigh = await make(page, "B");
  const longTitle =
    "Titre long qui passe sur deux lignes dans la carte du tableau, et même davantage encore";
  const longPlain = await make(page, longTitle);
  const longHigh = await make(page, `${longTitle} bis`);
  await setTaskPriority(page, shortHigh, "2");
  await setTaskPriority(page, longHigh, "2");
  await openBoard(page);
  if (!isWide(page)) await chooseTab(page, "unstarted");

  const measure = (id: string) =>
    boardCard(page, id).evaluate((wrapper) => {
      const card = wrapper.querySelector("[data-task-card]")!;
      const first = card.firstElementChild as HTMLElement;
      // Priorité seule : le premier enfant est la rangée titre + badge ; sinon, le titre lui-même.
      const row = first.tagName === "DIV" ? first : null;
      const title = (row?.firstElementChild ?? first) as HTMLElement;
      const badge = row?.lastElementChild ?? null;
      const cardBox = card.getBoundingClientRect();
      return {
        height: cardBox.height,
        legend: card.querySelector("[data-card-legend]") !== null,
        firstLineBottom:
          title.getBoundingClientRect().top +
          parseFloat(getComputedStyle(title).lineHeight),
        badgeBottom: badge?.getBoundingClientRect().bottom ?? null,
        badgeInside:
          badge === null ||
          badge.getBoundingClientRect().right <= cardBox.right,
      };
    });
  const [sp, sh, lp, lh] = [
    await measure(shortPlain),
    await measure(shortHigh),
    await measure(longPlain),
    await measure(longHigh),
  ];

  expect(sh.legend).toBe(false);
  expect(lh.legend).toBe(false);
  expect(Math.abs(sh.height - sp.height)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(lh.height - lp.height)).toBeLessThanOrEqual(0.5);
  expect(lp.height).toBeGreaterThan(sp.height);
  for (const card of [sh, lh]) {
    expect(card.badgeBottom).not.toBeNull();
    expect(card.badgeBottom!).toBeLessThanOrEqual(card.firstLineBottom + 0.5);
    expect(card.badgeInside).toBe(true);
  }
});

test("@mobile carte réelle à légende longue (espace, échéance, compteur, priorité) : le badge de priorité n'est jamais seul sur une ligne, rien ne déborde de la carte", async ({
  page,
}) => {
  await start(page, { side: "pro" });
  const task = await makeInSpace(
    page,
    "Légende longue pour voir la carte passer à la ligne",
    userDay(9),
  );
  await setTaskPriority(page, task, "2");
  created.push(
    await addSubtask(page, task, uniqueTitle(`${PREFIX} Légende fille`)),
  );
  await openBoard(page);
  await chooseTab(page, "unstarted");
  const target = boardCard(page, task);
  const legend = target.locator("[data-card-legend]");
  await expect(legend).toContainText("0/1");

  const layout = await legend.evaluate((el) => {
    const group = el.querySelector("[data-legend-group]")!;
    const [last, badge] = Array.from(group.children).map((child) =>
      child.getBoundingClientRect(),
    );
    const card = el.closest("[data-task-card]")!;
    return {
      sameLine: Math.abs(
        (last.top + last.bottom) / 2 - (badge.top + badge.bottom) / 2,
      ),
      overflow: card.scrollWidth - card.clientWidth,
      badgeInside: badge.right <= card.getBoundingClientRect().right,
    };
  });

  expect(layout.sameLine).toBeLessThanOrEqual(2);
  expect(layout.overflow).toBeLessThanOrEqual(0);
  expect(layout.badgeInside).toBe(true);
});
