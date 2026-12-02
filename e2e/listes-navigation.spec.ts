import {
  expect,
  type Browser,
  type Page,
  type Request,
  test,
} from "@playwright/test";

import fr from "../messages/fr.json";
import { probeRemoteImage, watchCspViolations } from "./csp";
import { signIn } from "./session";
import { isDesktop, uniqueTitle } from "./todo";

// Passage entre Courses, Wishlist et Bucket List sans rechargement (spec listes-navigation, BRAIN-100).
// Une seule CSP pour toute la section `/lists/*` ; entrer dans la section ou en sortir charge un document neuf
// (garde-fou de section), rester dedans reste côté client. Documents comptés par `page.on("request")`
// (`isNavigationRequest()` du cadre principal, hors redirections intermédiaires) ; un marqueur posé sur `window`
// prouve l'absence de rechargement. Les scénarios qui exigent le temps réel (Ably) portent @ably : exclus en CI
// (`--grep-invert @ably`, pas de clé), comme dans listes-partage.spec.ts.
test.use({ locale: "fr-FR" });

type Marked = { __marker?: number };

/** Compte les documents chargés dans le cadre principal (une redirection serveur compte pour un seul). */
function countDocuments(page: Page) {
  const urls: string[] = [];
  page.on("request", (request: Request) => {
    if (
      request.isNavigationRequest() &&
      request.frame() === page.mainFrame() &&
      request.redirectedFrom() === null
    ) {
      urls.push(new URL(request.url()).pathname);
    }
  });
  return {
    get count() {
      return urls.length;
    },
    get urls() {
      return [...urls];
    },
    reset() {
      urls.length = 0;
    },
  };
}

/** WebSockets ouverts vers Ably (le SDK n'est chargé et connecté que si la CSP l'autorise). */
function watchAblySockets(page: Page) {
  const sockets: { closed: boolean }[] = [];
  page.on("websocket", (socket) => {
    if (!/ably/i.test(socket.url())) return;
    const entry = { closed: false };
    socket.on("close", () => {
      entry.closed = true;
    });
    sockets.push(entry);
  });
  return {
    get live() {
      return sockets.some((s) => !s.closed);
    },
  };
}

async function setMarker(page: Page) {
  await page.evaluate(() => {
    (window as unknown as Marked).__marker = 1;
  });
}

async function markerAlive(page: Page): Promise<boolean> {
  return (
    (await page.evaluate(() => (window as unknown as Marked).__marker)) === 1
  );
}

const listsNav = (page: Page) =>
  page.getByRole("navigation", { name: fr.listsNav.label });

async function expectOnShopping(page: Page) {
  await expect(page).toHaveURL(/\/lists\/shopping$/);
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
}

const quickField = (page: Page) =>
  page.getByRole("textbox", { name: fr.shopping.quickAdd.label });
const launcher = (page: Page) =>
  page.getByRole("button", { name: fr.shopping.quickAdd.open, exact: true });
const row = (page: Page, label: string) =>
  page.getByRole("checkbox", { name: label, exact: true });

async function addItem(page: Page, label: string) {
  if ((page.viewportSize()?.width ?? 1280) < 1024) {
    await expect(launcher(page).or(quickField(page))).toBeVisible();
    if (await launcher(page).isVisible()) await launcher(page).click();
  }
  await quickField(page).click();
  await page.keyboard.type(label);
  await page.keyboard.press("Enter");
  await expect(row(page, label)).toBeVisible();
}

async function removeItem(page: Page, label: string) {
  await page
    .getByRole("button", {
      name: fr.shopping.itemMenu.trigger.replace("{label}", label),
    })
    .first()
    .click();
  await page
    .getByRole("menuitem", { name: fr.shopping.itemMenu.remove })
    .click();
  await expect(row(page, label)).toHaveCount(0);
  await expect(page.getByTestId("removed-toast")).toBeHidden({
    timeout: 10_000,
  });
}

// Second contexte du même compte : reprend la session de la page, connecté sur les Courses.
async function secondDevice(browser: Browser, page: Page): Promise<Page> {
  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    locale: "fr-FR",
    viewport: page.viewportSize() ?? undefined,
  });
  const other = await context.newPage();
  await other.goto("/lists/shopping");
  await expect(other.getByTestId("shopping-frost")).toHaveCount(0);
  return other;
}

// Ajout par un second appareil : la ligne apparaît sur la page observée sans qu'aucun document ne se charge.
async function expectRealtimeFromSecondDevice(
  browser: Browser,
  page: Page,
  docs: ReturnType<typeof countDocuments>,
  sockets: ReturnType<typeof watchAblySockets>,
) {
  await expect.poll(() => sockets.live, { timeout: 15_000 }).toBe(true);
  const other = await secondDevice(browser, page);
  const label = uniqueTitle("Navigation");
  const before = docs.count;
  try {
    await addItem(other, label);
    await expect(row(page, label)).toBeVisible({ timeout: 10_000 });
    expect(docs.count).toBe(before);
    expect(await markerAlive(page)).toBe(true);
  } finally {
    if ((await row(other, label).count()) > 0) await removeItem(other, label);
    await other.context().close();
  }
}

test("Courses → Wishlist → Bucket List → Courses par le contrôle segmenté : aucun document chargé", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  const docs = countDocuments(page);
  await signIn(page);
  await page.goto("/lists/shopping");
  await expectOnShopping(page);
  await setMarker(page);
  docs.reset();

  const steps: [string, RegExp, string][] = [
    [fr.listsNav.wishlist, /\/lists\/wishlist$/, fr.wishlist.title],
    [fr.listsNav.bucket, /\/lists\/bucket$/, fr.bucket.title],
    [fr.listsNav.shopping, /\/lists\/shopping$/, fr.shopping.title],
  ];
  for (const [name, url, title] of steps) {
    await listsNav(page).getByRole("link", { name }).click();
    await expect(page).toHaveURL(url);
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await expect(listsNav(page).getByRole("link", { name })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(await markerAlive(page)).toBe(true);
  }

  expect(docs.count).toBe(0);
  expect(violations).toEqual([]);
});

test("Wishlist atteinte depuis les Courses : l'image https distante se charge", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  await expectOnShopping(page);
  await setMarker(page);

  await listsNav(page)
    .getByRole("link", { name: fr.listsNav.wishlist })
    .click();
  await expect(page).toHaveURL(/\/lists\/wishlist$/);
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);

  expect(await markerAlive(page)).toBe(true);
  const probe = await probeRemoteImage(page);
  expect(probe.violated).toBe(false);
  expect(probe.loaded).toBe(true);
});

test("Courses atteintes depuis la Wishlist : le temps réel est connecté, un ajout d'un second appareil apparaît seul @ably", async ({
  page,
  browser,
}) => {
  const sockets = watchAblySockets(page);
  const docs = countDocuments(page);
  await signIn(page);
  await page.goto("/lists/wishlist");
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  await setMarker(page);

  await listsNav(page)
    .getByRole("link", { name: fr.listsNav.shopping })
    .click();
  await expectOnShopping(page);
  expect(await markerAlive(page)).toBe(true);

  await expectRealtimeFromSecondDevice(browser, page, docs, sockets);
});

// Bug corrigé : en arrivant sur les Courses depuis le tableau de bord (onglet, barre latérale, tuile, palette), le
// SDK Ably était bloqué par la CSP du tableau de bord. Désormais : exactement un document, puis temps réel.
type Entry = {
  name: string;
  open: (page: Page) => Promise<void>;
};

const entries: Entry[] = [
  {
    name: "barre d'onglets ou barre latérale",
    open: async (page) => {
      await page.locator('a[href="/lists"]:visible').first().click();
    },
  },
  {
    name: "tuile Courses",
    open: async (page) => {
      const tile = page.getByTestId("tile-shopping");
      await expect(tile).toBeVisible();
      await tile.getByRole("link").click();
    },
  },
  {
    name: "palette de commandes",
    open: async (page) => {
      if (isDesktop(page)) await page.keyboard.press("ControlOrMeta+k");
      else
        await page
          .getByRole("banner")
          .getByRole("button", { name: fr.shell.openPalette })
          .click();
      const palette = page.getByRole("dialog", { name: fr.palette.title });
      await expect(palette).toBeVisible();
      await palette
        .getByRole("combobox", { name: fr.palette.search })
        .fill(fr.shell.lists);
      await palette
        .getByRole("option", { name: new RegExp(`^${fr.shell.lists}`) })
        .first()
        .click();
    },
  },
];

for (const entry of entries) {
  test(`depuis /dashboard par la ${entry.name} : exactement un document chargé`, async ({
    page,
  }) => {
    const docs = countDocuments(page);
    await signIn(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(
      page.getByRole("heading", { level: 1, name: fr.dashboard.title }),
    ).toBeVisible();
    docs.reset();

    await entry.open(page);
    await expectOnShopping(page);

    // Un document, jamais deux (garde-fou de section : pas de double rendu, pas de boucle).
    expect(docs.count).toBe(1);
    expect(docs.urls[0]).toMatch(/^\/lists(\/shopping)?$/);
  });

  test(`depuis /dashboard par la ${entry.name} : temps réel connecté sur les Courses @ably`, async ({
    page,
    browser,
  }) => {
    const sockets = watchAblySockets(page);
    const docs = countDocuments(page);
    await signIn(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    docs.reset();

    await entry.open(page);
    await expectOnShopping(page);
    expect(docs.count).toBe(1);
    await setMarker(page);

    await expectRealtimeFromSecondDevice(browser, page, docs, sockets);
  });
}

test("sortie de la Wishlist vers /dashboard : un document, CSP sans https: ni Ably", async ({
  page,
}) => {
  const docs = countDocuments(page);
  await signIn(page);
  await page.goto("/lists/wishlist");
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  docs.reset();

  const documentResponse = page.waitForResponse(
    (response) =>
      response.request().resourceType() === "document" &&
      new URL(response.url()).pathname === "/dashboard",
  );
  await page.locator('a[href="/dashboard"]:visible').first().click();
  const response = await documentResponse;

  await expect(page).toHaveURL(/\/dashboard$/);
  expect(docs.count).toBe(1);
  const csp = (await response.headerValue("content-security-policy")) ?? "";
  const imgSrc = csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith("img-src"));
  expect(imgSrc).toBeDefined();
  expect(imgSrc).not.toContain("https:");
  expect(csp).not.toMatch(/ably/i);
  const probe = await probeRemoteImage(page);
  expect(probe.loaded).toBe(false);
  expect(probe.violated).toBe(true);
});

// Retour arrière dans les deux sens. Le nombre de documents reste borné : une boucle de rechargement le ferait
// grimper ; on relit le total après le dernier chargement pour prouver qu'il ne bouge plus.
test("retour arrière /dashboard ↔ /lists/wishlist : CSP de la section affichée, aucune boucle", async ({
  page,
}) => {
  const docs = countDocuments(page);
  await signIn(page);
  await page.goto("/dashboard");
  await expect(page.getByTestId("tile-wishlist")).toBeVisible();
  docs.reset();

  // Sens 1 : /dashboard → Wishlist (tuile) → retour → avance.
  await page.getByTestId("tile-wishlist").getByRole("link").click();
  await expect(page).toHaveURL(/\/lists\/wishlist$/);
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  expect((await probeRemoteImage(page)).loaded).toBe(true);

  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId("tile-wishlist")).toBeVisible();
  const onDashboard = await probeRemoteImage(page);
  expect(onDashboard.loaded).toBe(false);
  expect(onDashboard.violated).toBe(true);

  await page.goForward();
  await expect(page).toHaveURL(/\/lists\/wishlist$/);
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  const onWishlist = await probeRemoteImage(page);
  expect(onWishlist.violated).toBe(false);
  expect(onWishlist.loaded).toBe(true);

  // Sens 2 : Wishlist → /dashboard (navigation) → retour → Wishlist.
  await page.locator('a[href="/dashboard"]:visible').first().click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/lists\/wishlist$/);
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  expect((await probeRemoteImage(page)).loaded).toBe(true);
  await page.goForward();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect((await probeRemoteImage(page)).loaded).toBe(false);

  // Borné : 5 déplacements, au plus un document par déplacement et un rechargement de garde-fou chacun ; puis
  // plus aucun chargement une fois la page stabilisée.
  await page.waitForLoadState("load");
  const settled = docs.count;
  expect(settled).toBeLessThanOrEqual(10);
  await expect(page.getByTestId("tile-wishlist")).toBeVisible();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => resolve(0))),
  );
  expect(docs.count).toBe(settled);
});
