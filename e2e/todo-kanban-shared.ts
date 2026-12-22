import {
  type BrowserContext,
  type CDPSession,
  expect,
  type Locator,
  type Page,
  test as base,
} from "./fixtures";

import fr from "../messages/fr.json";
import { signIn } from "./session";
import {
  addSubtask,
  boardCard,
  boardColumn,
  type BoardPreferences,
  openBoard,
  quickAddTask,
  setBoardPreferences,
  sweepTasks,
  takeQuickAdded,
  trashTasks,
} from "./todo";

export const PREFIX = "KBe2e";

/**
 * `test` du tableau : le ménage de fin de test (`cleanUp`) est le démontage d'une fixture automatique, qui a son
 * propre délai. Dans un `afterEach`, il puiserait dans le délai du test (60 s en CI) : un test long ou arrêté par
 * le délai n'avait plus de temps pour sa corbeille (BRAIN-102, « Tâches non mises à la corbeille »). Mêmes garanties
 * qu'un `afterEach` : joué après un succès, un échec ou un délai dépassé. Le ménage se fait en base, en un lot
 * (`task-cleanup.ts`) : environ 0,1 s par tâche en local (24 tâches : 2,6 s), 12,4 s au plus en CI, mesurés sur un
 * seul run. 60 s gardent une marge pour les vagues lentes de Neon. Mesures : docs/features/brain-125-menage-e2e-en-lot/qa-report.md.
 */
export const test = base.extend<{ tidy: void }>({
  tidy: [
    async ({ page, context }, use) => {
      beginTest();
      await use();
      await cleanUp(page, context);
    },
    { auto: true, timeout: 60_000 },
  ],
});
export const STATUS = fr.tasks.detail.status;
export const BOARD = fr.tasks.board;

export type Category = keyof typeof STATUS & string;

/** Identifiants créés par le test en cours, mis à la corbeille à la fin. */
export const created: string[] = [];
/** Restes du préfixe balayés une fois par lancement. */
let swept = false;
/**
 * Marque du test en cours (fin de son identifiant, propre au test, + horodatage) : tous ses titres la portent, aucun autre test ne
 * la porte. Elle est en FIN de titre : une marque en tête allongeait les titres « courts » au point de passer à deux
 * lignes (le test « priorité seule » mesure des retours à la ligne). `KBe2e` reste en tête pour le balayage.
 */
let tag = "";
let counter = 0;

/** Marque propre au test en cours ; vide avant `start`. */
export function testTag(): string {
  return tag;
}

/** Début d'un titre de tâche du test en cours (`KBe2e <nom> <marque>`), sans le numéro d'ordre : pour la retrouver dans un texte. */
export function mark(name: string): string {
  return `${PREFIX} ${name} ${tag}`;
}

/** Titre d'une tâche du test en cours : unique, même avec deux fois le même nom. */
export function titleOf(name: string): string {
  return `${mark(name)}${++counter}`;
}

/**
 * Délai d'un test long, d'après sa durée MESURÉE en local (corps du test, ménage exclu : fixture `tidy`). La CI est
 * environ 4 fois plus lente (base éphémère, runner à 2 cœurs : 4,1 min en local contre 16,2 min en CI pour ce
 * fichier, 2026-12-02) : délai = 5 × la durée locale, jamais en dessous des 60 s par défaut de la CI. Un test qui
 * ne dérive pas n'a pas besoin de cet appel.
 */
export function budget(localSeconds: number): void {
  test.setTimeout(Math.max(test.info().timeout, localSeconds * 5_000));
}

/** Remise à zéro avant chaque test : plus aucune tâche ni marque du test précédent. */
export function beginTest(): void {
  created.length = 0;
  takeQuickAdded();
  tag = "";
  counter = 0;
}

/**
 * Ménage de fin de test, même après un échec : geste interrompu relâché, réseau rétabli, puis corbeille de tout ce
 * que le test a créé (identifiants notés ET créés par l'ajout rapide sans avoir été notés). Un test en échec balaye
 * en plus tout ce qui porte sa marque : un identifiant jamais rendu à `created` (échec en plein ajout) ne reste pas
 * dans le compte e2e. Le ménage qui échoue lève, après avoir tenté le balayage.
 */
export async function cleanUp(
  page: Page,
  context: BrowserContext,
): Promise<void> {
  await page.mouse.up().catch(() => {});
  await context.setOffline(false);
  const info = test.info();
  const failed = info.status !== info.expectedStatus;
  const ids = [...new Set([...created, ...takeQuickAdded()])];
  let cause: unknown;
  try {
    if (ids.length > 0) await trashTasks(page, ids);
  } catch (error) {
    cause = error;
  }
  if ((failed || cause !== undefined) && tag !== "") {
    try {
      await sweepTasks(page, PREFIX, tag);
    } catch (error) {
      cause ??= error;
    }
  }
  if (cause !== undefined) throw cause;
}

export function watchConsole(page: Page): string[] {
  const messages: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "warning" || message.type() === "error") {
      messages.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    messages.push(`pageerror: ${error.message}`);
  });
  return messages;
}

/**
 * Marque du test, connexion, balayage des restes (une fois), préférences du tableau remises à leurs valeurs de
 * départ (filtre d'espace compris), puis `/tasks` ; rend la console relevée.
 */
export async function start(
  page: Page,
  preferences: BoardPreferences = {},
): Promise<string[]> {
  tag = `${test.info().testId.slice(-4)}${Date.now().toString(36).slice(-5)}-`;
  await signIn(page);
  await page.context().clearCookies({ name: /^bmb_contexts_/ });
  if (!swept) {
    swept = true;
    await sweepTasks(page, PREFIX);
  }
  await setBoardPreferences(page, preferences);
  const messages = watchConsole(page);
  await openBoard(page);
  return messages;
}

/** Crée une tâche par l'ajout rapide (colonne « À faire ») et attend sa carte. */
export async function make(page: Page, name: string): Promise<string> {
  const id = await quickAddTask(page, titleOf(name));
  created.push(id);
  await expect(boardCard(page, id)).toBeAttached();
  return id;
}

/** Sous-tâche créée par le détail de sa parente, notée pour la corbeille dès sa création. */
export async function makeSubtask(
  page: Page,
  parentId: string,
  name: string,
): Promise<string> {
  const id = await addSubtask(page, parentId, titleOf(name));
  created.push(id);
  return id;
}

export function isWide(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) >= 768;
}

export function overlay(page: Page): Locator {
  return page.locator("[data-board-overlay]");
}

export function boardOf(page: Page): Locator {
  return page.locator("[data-board-column]").first().locator("..");
}

export function tabOf(page: Page, category: Category): Locator {
  return page
    .getByRole("tablist")
    .getByRole("tab", { name: new RegExp(`^${STATUS[category]}`) });
}

export function inColumn(page: Page, category: Category, id: string): Locator {
  return boardCard(boardColumn(page, category), id);
}

/** Ordre, de haut en bas, de quelques cartes d'une colonne (les autres cartes du compte sont ignorées). */
export function orderOf(
  page: Page,
  category: Category,
  ids: readonly string[],
): Promise<string[]> {
  return boardColumn(page, category)
    .locator("[data-board-card]")
    .evaluateAll(
      (cards, wanted) =>
        cards
          .map((card) => card.getAttribute("data-board-card")!)
          .filter((id) => wanted.includes(id)),
      [...ids],
    );
}

/** Vraie tabulation depuis le début de la page jusqu'à `target` (au plus 80 arrêts). */
export async function tabTo(page: Page, target: Locator): Promise<void> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });
  for (let stop = 0; stop < 80; stop++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error("carte jamais atteinte par Tab");
}

/** Attend l'enregistrement du dépôt fait par `gesture` : réponse de l'action, puis tableau au repos. */
export async function saved(
  page: Page,
  gesture: () => Promise<void>,
): Promise<void> {
  const response = page.waitForResponse(
    (candidate) =>
      candidate.request().method() === "POST" &&
      (candidate.request().postData() ?? "").includes('"tasks.move"'),
  );
  await gesture();
  await response;
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

/** Attend l'enregistrement de l'état du bandeau Annulée (préférence en cookie) avant tout rechargement. */
export async function bandSaved(page: Page, gesture: () => Promise<void>) {
  const response = page.waitForResponse(
    (candidate) =>
      candidate.request().method() === "POST" &&
      (candidate.request().postData() ?? "").includes('"canceledOpen"'),
  );
  await gesture();
  await response;
}

// ---------- Souris (768 px et plus)

/** Amène la colonne en entier dans la partie visible du tableau (défilement horizontal du tableau seul). */
export async function showColumn(
  page: Page,
  category: Category,
): Promise<void> {
  await boardColumn(page, category).evaluate((el) => {
    const board = el.parentElement!;
    const rect = el.getBoundingClientRect();
    const field = board.getBoundingClientRect();
    if (rect.right > field.right) board.scrollLeft += rect.right - field.right;
    else if (rect.left < field.left) board.scrollLeft -= field.left - rect.left;
  });
}

/** Partie d'une boîte visible dans le tableau et dans la fenêtre. */
export async function visiblePart(
  page: Page,
  locator: Locator,
): Promise<{ left: number; right: number; top: number; bottom: number }> {
  const box = await locator.boundingBox();
  const field = await boardOf(page).boundingBox();
  if (!box || !field) throw new Error("élément sans boîte");
  const viewport = page.viewportSize()!;
  return {
    left: Math.max(box.x, field.x, 0),
    right: Math.min(box.x + box.width, field.x + field.width, viewport.width),
    top: Math.max(box.y, 0),
    bottom: Math.min(box.y + box.height, viewport.height),
  };
}

/** Point de saisie d'une carte : le milieu de sa partie visible. */
export async function grabPoint(
  page: Page,
  id: string,
): Promise<{ x: number; y: number }> {
  const part = await visiblePart(page, boardCard(page, id));
  expect(part.right - part.left).toBeGreaterThan(40);
  return { x: (part.left + part.right) / 2, y: (part.top + part.bottom) / 2 };
}

/** Point de dépôt au milieu de la partie visible d'une colonne, loin de son en-tête. */
export async function columnPoint(
  page: Page,
  category: Category,
): Promise<{ x: number; y: number }> {
  const part = await visiblePart(page, boardColumn(page, category));
  expect(part.right - part.left).toBeGreaterThan(40);
  return {
    x: (part.left + part.right) / 2,
    y: Math.min((part.top + part.bottom) / 2, part.bottom - 40),
  };
}

export async function dragWithMouse(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y, { steps: 2 });
  await expect(overlay(page)).toBeVisible();
  await page.mouse.move(to.x, to.y, { steps: 15 });
  await page.mouse.up();
  await expect(overlay(page)).toHaveCount(0);
}

/**
 * Glisse une carte à la souris au milieu d'une colonne (ou sur le bandeau replié). Colonne d'arrivée et carte
 * visibles ensemble : glisser direct. Trop éloignées pour tenir ensemble dans le tableau : la carte est portée
 * au bord du tableau, dont le défilement automatique amène la colonne d'arrivée.
 */
export async function mouseToColumn(
  page: Page,
  id: string,
  category: Category,
): Promise<void> {
  await showColumn(page, category);
  const part = await visiblePart(page, boardCard(page, id));
  if (part.right - part.left > 40) {
    await dragWithMouse(
      page,
      await grabPoint(page, id),
      await columnPoint(page, category),
    );
    return;
  }
  await boardCard(page, id).evaluate((el) => {
    const column = el.closest("[data-board-column]")!;
    const board = column.parentElement!;
    const rect = column.getBoundingClientRect();
    const field = board.getBoundingClientRect();
    if (rect.right > field.right) board.scrollLeft += rect.right - field.right;
    else if (rect.left < field.left) board.scrollLeft -= field.left - rect.left;
  });
  const from = await grabPoint(page, id);
  const field = (await boardOf(page).boundingBox())!;
  const target = (await boardColumn(page, category).boundingBox())!;
  const edge =
    target.x < from.x
      ? Math.max(field.x, 0) + 12
      : Math.min(field.x + field.width, page.viewportSize()!.width) - 12;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y, { steps: 2 });
  await expect(overlay(page)).toBeVisible();
  await page.mouse.move(edge, from.y, { steps: 15 });
  await expect
    .poll(() =>
      boardColumn(page, category).evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const board = el.parentElement!.getBoundingClientRect();
        return rect.left >= board.left - 1 && rect.right <= board.right + 1;
      }),
    )
    .toBe(true);
  const drop = await columnPoint(page, category);
  await page.mouse.move(drop.x, drop.y, { steps: 8 });
  await page.mouse.up();
  await expect(overlay(page)).toHaveCount(0);
}

// ---------- Doigt (onglets, sous 768 px)

/** Doigt posé, déplacé et levé par de vrais événements tactiles (Chromium). */
export class Finger {
  private constructor(private readonly cdp: CDPSession) {}

  static async on(page: Page): Promise<Finger> {
    return new Finger(await page.context().newCDPSession(page));
  }

  async down(point: { x: number; y: number }): Promise<void> {
    await this.cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
    });
  }

  /** Glisse en petits pas, comme un doigt. */
  async move(
    from: { x: number; y: number },
    to: { x: number; y: number },
    steps = 12,
  ): Promise<void> {
    for (let step = 1; step <= steps; step++) {
      await this.cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          {
            x: from.x + ((to.x - from.x) * step) / steps,
            y: from.y + ((to.y - from.y) * step) / steps,
          },
        ],
      });
    }
  }

  async up(): Promise<void> {
    await this.cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  }
}

/** Milieu d'une boîte déjà à l'écran (aucun défilement : le point d'un autre élément resterait juste). */
export async function middle(
  locator: Locator,
): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("élément sans boîte");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Barre d'onglets immobile : la boîte d'un onglet ne se lit qu'alors. */
export async function waitForStillTabs(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.getByRole("tablist").evaluate(
        (bar) =>
          new Promise<boolean>((resolve) => {
            const before = bar.scrollLeft;
            setTimeout(() => resolve(bar.scrollLeft === before), 120);
          }),
      ),
    )
    .toBe(true);
}

/**
 * Choisit un onglet. dnd-kit avale tout clic dans les 50 ms qui suivent un glisser : le toucher est rejoué
 * jusqu'à ce que l'onglet soit choisi.
 */
export async function chooseTab(page: Page, category: Category): Promise<void> {
  const tab = tabOf(page, category);
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", {
      timeout: 500,
    });
  }).toPass();
  await waitForStillTabs(page);
}

/** Amène un onglet en entier dans la barre (défilement de la barre seule). */
export async function showTab(page: Page, category: Category): Promise<void> {
  await tabOf(page, category).evaluate((tab) => {
    const bar = tab.parentElement!;
    const rect = tab.getBoundingClientRect();
    const field = bar.getBoundingClientRect();
    if (rect.right > field.right - 40) {
      bar.scrollLeft += rect.right - field.right + 40;
    } else if (rect.left < field.left + 40) {
      bar.scrollLeft -= field.left + 40 - rect.left;
    }
  });
  await waitForStillTabs(page);
}

/** Appui long sur la carte (saisie au bout de 250 ms), puis dépôt sur l'onglet d'une colonne. */
export async function fingerToTab(
  page: Page,
  id: string,
  category: Category,
): Promise<void> {
  await showTab(page, category);
  const finger = await Finger.on(page);
  const from = await middle(boardCard(page, id));
  await finger.down(from);
  await expect(overlay(page)).toBeVisible();
  await finger.move(from, await middle(tabOf(page, category)));
  await finger.up();
  await expect(overlay(page)).toHaveCount(0);
}

/** Appui long sur une carte, amenée au milieu de l'écran (hors de la barre du bas), puis dépôt sur une autre. */
export async function fingerOnto(
  page: Page,
  moved: string,
  onto: string,
): Promise<void> {
  await boardCard(page, moved).evaluate((el) =>
    el.scrollIntoView({ block: "center" }),
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const before = window.scrollY;
            setTimeout(() => resolve(window.scrollY === before), 120);
          }),
      ),
    )
    .toBe(true);
  const finger = await Finger.on(page);
  const from = await middle(boardCard(page, moved));
  await finger.down(from);
  await expect(overlay(page)).toBeVisible();
  await finger.move(from, await middle(boardCard(page, onto)));
  await finger.up();
  await expect(overlay(page)).toHaveCount(0);
}

/** Dépose une carte dans une colonne : souris au milieu de la colonne, ou doigt sur son onglet. */
export async function moveTo(
  page: Page,
  id: string,
  category: Category,
): Promise<void> {
  await saved(page, () =>
    isWide(page)
      ? mouseToColumn(page, id, category)
      : fingerToTab(page, id, category),
  );
  await expect(inColumn(page, category, id)).toBeAttached();
}

/**
 * Précondition des scénarios d'ordre : « À faire » a déjà des clés d'ordre. Une colonne sans clé range ses
 * arrivées par `listOrder` (ordre de création), pas en tête (spec : « en tête si la colonne a déjà des clés, sans
 * clé sinon »). Un compte e2e neuf (CI) n'en a aucune ; sur `dev`, des restes d'anciens parcours en donnaient.
 * Une carte « socle » fait l'aller-retour « À faire » → « En cours » → « À faire » : le dépôt lui donne une clé,
 * et les cartes créées ensuite arrivent devant. Mise à la corbeille en fin de test, avec les autres.
 */
export async function keyUnstartedColumn(page: Page): Promise<void> {
  const anchor = await make(page, "Socle d'ordre");
  if (!isWide(page)) await chooseTab(page, "unstarted");
  await moveTo(page, anchor, "started");
  if (!isWide(page)) await chooseTab(page, "started");
  await moveTo(page, anchor, "unstarted");
  if (!isWide(page)) await chooseTab(page, "unstarted");
}

/**
 * Précondition des mesures de hauteur : crée des cartes dans « À faire » jusqu'à ce que `enough` soit vrai
 * (au plus `max`). Les colonnes sont étirées à la plus haute ; un compte e2e neuf a une colonne de deux cartes.
 * Le résultat est vérifié, pas supposé. Beaucoup d'ajouts : délai du test triplé (la corbeille de fin de test, en
 * un lot, n'y compte pas).
 */
export async function fillUnstartedUntil(
  page: Page,
  enough: () => Promise<boolean>,
  max = 24,
): Promise<void> {
  test.slow();
  for (let count = 0; count < max && !(await enough()); count++) {
    await make(page, `Remplissage ${count + 1}`);
  }
  expect(
    await enough(),
    `colonne « À faire » pas assez haute après ${max} cartes`,
  ).toBe(true);
}

/** Recharge et attend le tableau hydraté. */
export async function reloadBoard(page: Page): Promise<void> {
  await page.reload();
  await expect(boardColumn(page, "unstarted")).toBeAttached();
  await expect(page.locator('[id^="DndLiveRegion-"]')).toBeAttached();
}

/** Laisse passer deux images : sert à vérifier qu'un détail ne s'ouvre pas (une absence ne s'attend pas). */
export async function twoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}

export type Rgb = [number, number, number];

/** Contraste WCAG de deux couleurs opaques. */
export function contrast(a: Rgb, b: Rgb): number {
  const luminance = (color: Rgb): number => {
    const [r, g, b] = color.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Pixels réellement affichés (capture d'écran), lus à des points de la page. La capture est décodée dans la page
 * (`createImageBitmap`, sans requête : la CSP ne s'en mêle pas). Écran à 1 pixel par px CSS (projet ordinateur).
 */
export async function pixelsAt(
  page: Page,
  points: { x: number; y: number }[],
): Promise<Rgb[]> {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(
    async ({ png, points }) => {
      const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0);
      return points.map(({ x, y }) => {
        const [r, g, b] = context.getImageData(x, y, 1, 1).data;
        return [r, g, b] as [number, number, number];
      });
    },
    { png, points },
  );
}

export async function pixelsIn(
  page: Page,
  locator: Locator,
  inset = 0,
): Promise<Rgb[]> {
  const box = (await locator.boundingBox())!;
  const points: { x: number; y: number }[] = [];
  for (
    let y = Math.ceil(box.y) + inset;
    y < Math.floor(box.y + box.height) - inset;
    y++
  ) {
    for (
      let x = Math.ceil(box.x) + inset;
      x < Math.floor(box.x + box.width) - inset;
      x++
    ) {
      points.push({ x, y });
    }
  }
  return pixelsAt(page, points);
}

/** Contraste du trait le plus marqué d'une boîte (texte, icône) contre le fond donné. */
export function strongest(pixels: Rgb[], background: Rgb): number {
  return Math.max(...pixels.map((pixel) => contrast(pixel, background)));
}
