import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

import fr from "../messages/fr.json";
import { signIn } from "./session";
import { uniqueTitle } from "./todo";

// Partage de la liste de courses par lien (spec listes, scénarios 4 à 7). Propriétaire connecté (`page`) et invité
// anonyme dans un second contexte de navigateur (`browser.newContext()`, sans cookie).
//
// JETON : le lien est lu dans la feuille « Partager » et utilisé tel quel, jamais écrit dans un log, un rapport
// ni un nom de test. Seul le chemin `/l/<jeton>` est gardé (l'origine du lien suit la configuration du serveur,
// pas l'hôte testé). `playwright.config.ts` pose `trace: "off"` et ne demande ni capture ni vidéo : rien ne
// sauvegarde l'URL. Un message d'échec Playwright peut citer le chemin d'un `goto` ; les jetons de test sont
// régénérés puis révoqués par le nettoyage (base `dev`, compte e2e).
//
// PRÉREQUIS :
// - Migrations 0012 à 0014 sur la base visée (tables de partage, rôle `app_guest`, fonctions `guest.*`).
// - Scénarios invité : `DATABASE_GUEST_URL` dans l'environnement du serveur de test (rôle `app_guest`). Absente,
//   ils sont sautés (geste de dev d'Antoine : docs/features/listes/plan.md, tâche 35).
// - Synchro instantanée et réseau coupé : `ABLY_API_KEY` (application « previews et local »), jamais en CI.
// - « Lien réaffiché » : `SHARE_TOKEN_KEY` (sinon la feuille dit « régénérer pour l'afficher ici »).
test.use({ locale: "fr-FR" });

const GUEST_SKIP = "DATABASE_GUEST_URL absente : voir le geste de dev";
const hasGuestDb = Boolean(process.env.DATABASE_GUEST_URL);
const hasAbly = Boolean(process.env.ABLY_API_KEY) && !process.env.CI;

const SYNC_BUDGET = 2_500;

const ownerLabels: string[] = [];
const guestContexts: BrowserContext[] = [];
let ownerTouched = false;

test.beforeEach(async ({ context }) => {
  await context.clearCookies();
  ownerTouched = false;
});

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// La pastille « invité » entre dans le nom accessible de la ligne côté propriétaire.
const row = (page: Page, label: string) =>
  page.getByRole("checkbox", {
    name: new RegExp(`^${escape(label)}( ${fr.guest.badge})?$`),
  });

const quickField = (page: Page) =>
  page.getByRole("textbox", { name: fr.shopping.quickAdd.label });

const shareDialog = (page: Page) =>
  page.getByRole("dialog", { name: fr.shopping.share.title });

async function openOwnerList(page: Page) {
  ownerTouched = true;
  await signIn(page);
  await page.goto("/lists/shopping");
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
}

async function openShare(page: Page): Promise<Locator> {
  await page
    .getByRole("button", { name: fr.shopping.share.trigger, exact: true })
    .click();
  const dialog = shareDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(fr.shopping.share.loading)).toHaveCount(0);
  return dialog;
}

// Chemin `/l/<jeton>` du lien affiché (jamais l'origine, jamais écrit nulle part).
async function linkPath(dialog: Locator): Promise<string> {
  const text = await dialog.getByText(/\/l\//).first().textContent();
  return new URL((text ?? "").trim()).pathname;
}

async function createLink(
  page: Page,
): Promise<{ dialog: Locator; path: string }> {
  const dialog = await openShare(page);
  await dialog
    .getByRole("button", { name: fr.shopping.share.create, exact: true })
    .click();
  await expect(dialog.getByText(/\/l\//).first()).toBeVisible();
  return { dialog, path: await linkPath(dialog) };
}

async function confirmAction(dialog: Locator, action: "regenerate" | "revoke") {
  await dialog
    .getByRole("button", { name: fr.shopping.share[action], exact: true })
    .click();
  // La confirmation est un second dialogue, au titre propre ; même libellé sur son bouton rouge.
  const confirm = dialog.page().getByRole("dialog", {
    name: fr.shopping.share[`${action}Title`],
  });
  await expect(
    confirm.getByRole("button", { name: fr.shopping.share.cancel }),
  ).toBeVisible();
  await confirm
    .getByRole("button", { name: fr.shopping.share[action], exact: true })
    .click();
  await expect(confirm).toHaveCount(0);
}

async function addOwnerItem(page: Page, label: string) {
  ownerLabels.push(label);
  await quickField(page).click();
  await page.keyboard.type(label);
  await page.keyboard.press("Enter");
  await expect(row(page, label)).toBeVisible();
}

async function newGuest(
  browser: import("@playwright/test").Browser,
  page: Page,
  baseURL: string | undefined,
) {
  const context = await browser.newContext({
    baseURL,
    locale: "fr-FR",
    viewport: page.viewportSize(),
  });
  guestContexts.push(context);
  return context.newPage();
}

async function addGuestItem(guest: Page, label: string) {
  await quickField(guest).click();
  await guest.keyboard.type(label);
  await guest.keyboard.press("Enter");
  await expect(row(guest, label)).toBeVisible();
}

// Nettoyage : contextes invités fermés, lien révoqué, articles de test supprimés (cochés vidés d'abord : un rayon
// tout coché est replié, ses lignes sont masquées). Le compte e2e ne porte aucune autre donnée de courses.
test.afterEach(async ({ page }) => {
  await Promise.all(guestContexts.splice(0).map((c) => c.close()));
  if (!ownerTouched) return;
  const labels = [...new Set(ownerLabels.splice(0))];
  await page.goto("/lists/shopping");
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);

  const share = page.getByRole("button", {
    name: fr.shopping.share.trigger,
    exact: true,
  });
  if ((await share.count()) > 0) {
    const dialog = await openShare(page);
    const revoke = dialog.getByRole("button", {
      name: fr.shopping.share.revoke,
      exact: true,
    });
    if ((await revoke.count()) > 0) await confirmAction(dialog, "revoke");
    await page.keyboard.press("Escape");
    await expect(shareDialog(page)).toHaveCount(0);
  }

  if (labels.length === 0) return;
  const clear = page.getByRole("button", { name: /^Vider les cochés/ });
  if ((await clear.count()) > 0) {
    await clear.click();
    await page
      .getByRole("dialog", { name: fr.shopping.clearChecked.title })
      .getByRole("button", { name: fr.shopping.clearChecked.confirm })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  for (const label of labels) {
    while ((await row(page, label).count()) > 0) {
      const before = await row(page, label).count();
      await page
        .getByRole("button", {
          name: fr.shopping.itemMenu.trigger.replace("{label}", label),
        })
        .first()
        .click();
      await page
        .getByRole("menuitem", { name: fr.shopping.itemMenu.remove })
        .click();
      await expect(row(page, label)).toHaveCount(before - 1);
    }
  }
  await expect(page.getByTestId("removed-toast")).toBeHidden({
    timeout: 10_000,
  });
  await page.reload();
  for (const label of labels) await expect(row(page, label)).toHaveCount(0);
});

// --- Sans base invité ni Ably -------------------------------------------------------------------------------

test("en-têtes noindex, no-referrer et no-store sur /l/<jeton>", async ({
  page,
}) => {
  const unknown = `/l/${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const response = await page.request.get(unknown);
  const headers = response.headers();
  expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["cache-control"]).toBe("no-store");
});

test("l'URL /lists/shopping demande une connexion sans session", async ({
  page,
}) => {
  await page.goto("/lists/shopping");
  await expect(page).toHaveURL(/\/login/);
});

// Scénario 4, première moitié : lien, QR et Copier ; même lien à la réouverture (« le lendemain »).
test("la feuille Partager crée le lien, son QR et Copier, et les réaffiche à la réouverture", async ({
  page,
}) => {
  test.skip(
    !process.env.SHARE_TOKEN_KEY,
    "SHARE_TOKEN_KEY absente : le lien n'est pas réaffichable",
  );
  await openOwnerList(page);
  const { dialog, path } = await createLink(page);
  expect(path).toMatch(/^\/l\/[^/]+$/);
  await expect(
    dialog.getByRole("img", { name: fr.shopping.share.qrAlt }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: fr.shopping.share.copy, exact: true }),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
  const reopened = await openShare(page);
  expect(await linkPath(reopened)).toBe(path);
  await expect(
    reopened.getByRole("img", { name: fr.shopping.share.qrAlt }),
  ).toBeVisible();
  await expect(reopened.getByText(fr.shopping.share.hidden)).toHaveCount(0);
});

// --- Page invitée (DATABASE_GUEST_URL) ----------------------------------------------------------------------

test.describe("page invitée", () => {
  test.skip(!hasGuestDb, GUEST_SKIP);

  test("aucun lien actif : /l/<jeton aléatoire> répond 404 et la page « lien invalide »", async ({
    page,
  }) => {
    const unknown = `/l/${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
    const response = await page.goto(unknown);
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: fr.guest.invalid.title }),
    ).toBeVisible();
  });

  // Scénarios 4 (seconde moitié) et 5 : l'invité ajoute et coche sans compte, le propriétaire le voit avec la
  // pastille, puis coche et l'invité le voit barré. Rechargements (la synchro instantanée est testée à part).
  test("l'invité ajoute et coche sans compte ; le propriétaire voit la pastille « invité »", async ({
    page,
    browser,
    baseURL,
  }) => {
    await openOwnerList(page);
    const milk = uniqueTitle("Lait");
    const butter = uniqueTitle("Beurre");
    const bread = uniqueTitle("Pain");
    await addOwnerItem(page, milk);
    await addOwnerItem(page, butter);
    const { path } = await createLink(page);
    await page.keyboard.press("Escape");

    const guest = await newGuest(browser, page, baseURL);
    const response = await guest.goto(path);
    expect(response?.status()).toBe(200);
    expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
    expect(response?.headers()["cache-control"]).toBe("no-store");
    await expect(row(guest, milk)).toBeVisible();

    await addGuestItem(guest, bread);
    await row(guest, milk).click();
    await expect(row(guest, milk)).toHaveAttribute("aria-checked", "true");

    await page.reload();
    await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
    ownerLabels.push(bread);
    await expect(
      page.getByRole("checkbox", {
        name: `${bread} ${fr.guest.badge}`,
        exact: true,
      }),
    ).toBeVisible();
    await expect(row(page, milk)).toHaveAttribute("aria-checked", "true");
    // Les articles du propriétaire n'ont pas la pastille.
    await expect(
      page.getByRole("checkbox", {
        name: `${butter} ${fr.guest.badge}`,
        exact: true,
      }),
    ).toHaveCount(0);

    await row(page, butter).click();
    await guest.reload();
    await expect(row(guest, butter)).toHaveAttribute("aria-checked", "true");
  });

  test("l'invité n'a aucune option de suppression, de renommage ni de vidage, et aucun autre lien", async ({
    page,
    browser,
    baseURL,
  }) => {
    await openOwnerList(page);
    const label = uniqueTitle("Riz");
    await addOwnerItem(page, label);
    const { path } = await createLink(page);
    await page.keyboard.press("Escape");

    const guest = await newGuest(browser, page, baseURL);
    await guest.goto(path);
    await expect(row(guest, label)).toBeVisible();

    await expect(guest.getByRole("menuitem")).toHaveCount(0);
    await expect(guest.getByRole("link")).toHaveCount(0);
    for (const forbidden of [
      fr.shopping.itemMenu.remove,
      fr.shopping.itemMenu.rename,
      fr.shopping.itemMenu.moveAisle,
      fr.shopping.share.trigger,
      /^Vider les cochés/,
    ]) {
      await expect(guest.getByRole("button", { name: forbidden })).toHaveCount(
        0,
      );
    }
    await expect(guest.getByText(fr.shopping.title)).toHaveCount(0);

    await guest.goto("/lists/shopping");
    await expect(guest).toHaveURL(/\/login/);
  });

  // Scénario 6 : régénérer (l'ancien lien meurt, identique à un lien inconnu), puis révoquer.
  test("régénérer tue l'ancien lien, révoquer tue le nouveau ; la feuille ne propose plus que « Créer un lien »", async ({
    page,
    browser,
    baseURL,
  }) => {
    await openOwnerList(page);
    const label = uniqueTitle("Café");
    await addOwnerItem(page, label);
    const { dialog, path: oldPath } = await createLink(page);

    const guest = await newGuest(browser, page, baseURL);
    await guest.goto(oldPath);
    await expect(row(guest, label)).toBeVisible();

    await confirmAction(dialog, "regenerate");
    await expect(dialog.getByText(/\/l\//).first()).toBeVisible();
    const newPath = await linkPath(dialog);
    expect(newPath).not.toBe(oldPath);

    // L'ancien lien : même page que pour un lien inconnu, même statut.
    const unknown = `/l/${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
    const oldResponse = await guest.goto(oldPath);
    expect(oldResponse?.status()).toBe(404);
    await expect(
      guest.getByRole("heading", { name: fr.guest.invalid.title }),
    ).toBeVisible();
    const oldBody = await guest.locator("main").innerText();
    const unknownResponse = await guest.goto(unknown);
    expect(unknownResponse?.status()).toBe(404);
    expect(await guest.locator("main").innerText()).toBe(oldBody);

    // Le nouveau lien fonctionne.
    const fresh = await newGuest(browser, page, baseURL);
    await fresh.goto(newPath);
    await expect(row(fresh, label)).toBeVisible();

    await confirmAction(dialog, "revoke");
    await expect(
      dialog.getByRole("button", {
        name: fr.shopping.share.create,
        exact: true,
      }),
    ).toBeVisible();
    for (const gone of [
      fr.shopping.share.copy,
      fr.shopping.share.regenerate,
      fr.shopping.share.revoke,
    ]) {
      await expect(
        dialog.getByRole("button", { name: gone, exact: true }),
      ).toHaveCount(0);
    }
    const revoked = await fresh.goto(newPath);
    expect(revoked?.status()).toBe(404);
    await expect(
      fresh.getByRole("heading", { name: fr.guest.invalid.title }),
    ).toBeVisible();
  });

  // --- Temps réel (Ably) : jamais en CI -----------------------------------------------------------------------

  test.describe("temps réel", () => {
    test.skip(
      !hasAbly,
      "ABLY_API_KEY absente (ou CI) : synchro instantanée jouée en local ou sur preview",
    );

    // Scénario 4 : changements vus des deux côtés sans recharger, en moins de ~2 s.
    test("la synchro est instantanée dans les deux sens (propriétaire et invité)", async ({
      page,
      browser,
      baseURL,
    }) => {
      await openOwnerList(page);
      const { path } = await createLink(page);
      await page.keyboard.press("Escape");
      const guest = await newGuest(browser, page, baseURL);
      await guest.goto(path);

      const fromOwner = uniqueTitle("Beurre");
      await addOwnerItem(page, fromOwner);
      await expect(row(guest, fromOwner)).toBeVisible({ timeout: SYNC_BUDGET });

      const fromGuest = uniqueTitle("Pain");
      ownerLabels.push(fromGuest);
      await addGuestItem(guest, fromGuest);
      await expect(
        page.getByRole("checkbox", {
          name: `${fromGuest} ${fr.guest.badge}`,
          exact: true,
        }),
      ).toBeVisible({ timeout: SYNC_BUDGET });

      await row(page, fromOwner).click();
      await expect(row(guest, fromOwner)).toHaveAttribute(
        "aria-checked",
        "true",
        { timeout: SYNC_BUDGET },
      );
      await row(guest, fromGuest).click();
      await expect(row(page, fromGuest)).toHaveAttribute(
        "aria-checked",
        "true",
        { timeout: SYNC_BUDGET },
      );
    });

    // Scénario 7 : réseau coupé côté invité, trois ajouts du propriétaire, retour du réseau, rattrapage seul.
    test("réseau coupé : l'invité retrouve les trois articles au retour du réseau, sans action", async ({
      page,
      browser,
      baseURL,
    }) => {
      await openOwnerList(page);
      const { path } = await createLink(page);
      await page.keyboard.press("Escape");
      const guest = await newGuest(browser, page, baseURL);
      await guest.goto(path);
      await expect(guest.getByRole("main")).toBeVisible();

      await guest.context().setOffline(true);
      const labels = ["Thé", "Sucre", "Farine"].map(uniqueTitle);
      for (const label of labels) await addOwnerItem(page, label);
      await guest.context().setOffline(false);

      for (const label of labels) {
        await expect(row(guest, label)).toBeVisible({ timeout: 20_000 });
      }
    });

    // Scénario 6 : l'invité de l'ancien lien ne reçoit plus rien après la régénération.
    test("l'invité de l'ancien lien ne reçoit plus rien après la régénération", async ({
      page,
      browser,
      baseURL,
    }) => {
      await openOwnerList(page);
      const { path } = await createLink(page);
      const guest = await newGuest(browser, page, baseURL);
      await guest.goto(path);

      const before = uniqueTitle("Huile");
      await page.keyboard.press("Escape");
      await addOwnerItem(page, before);
      await expect(row(guest, before)).toBeVisible({ timeout: SYNC_BUDGET });

      await openShare(page);
      await confirmAction(shareDialog(page), "regenerate");
      await page.keyboard.press("Escape");

      const after = uniqueTitle("Vinaigre");
      await addOwnerItem(page, after);
      // raccourci: attente fixe, une absence ne se prouve que par la durée — remplacer si Ably expose un signal.
      await page.waitForTimeout(3_000);
      await expect(row(guest, after)).toHaveCount(0);
    });
  });
});
