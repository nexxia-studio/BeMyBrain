import {
  expect,
  test as base,
  type BrowserContext,
  type Locator,
  type Page,
  type Response,
} from "./fixtures";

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
// - Scénarios invité : `DATABASE_GUEST_URL` dans l'environnement du serveur de test (rôle `app_guest`) ;
//   `pnpm dev:guest-password` la pose dans `.env` (base `dev`).
// - Synchro instantanée et réseau coupé : `ABLY_API_KEY` (application « previews et local »).
// - « Lien réaffiché » : `SHARE_TOKEN_KEY`.
// Aucun `test.skip` : les variables manquantes font échouer les tests. En CI (job e2e), `ABLY_API_KEY` n'est pas posée :
// les scénarios Ably portent le tag @ably dans le titre et sont exclus par `--grep-invert @ably`.
// Le nettoyage est une fixture automatique au délai propre de 120 s : la suppression différée de l'app (5 s par bulle)
// et l'attente des réponses du serveur le rendent long sur une base lente (un `afterEach` aurait 60 s en CI).
const test = base.extend<{ tidy: void }>({
  tidy: [
    async ({ page }, use) => {
      ownerTouched = false;
      await use();
      await cleanUp(page);
    },
    { auto: true, timeout: 120_000 },
  ],
});

test.use({ locale: "fr-FR" });

const SYNC_BUDGET = 2_500;

const ownerLabels: string[] = [];
const guestContexts: BrowserContext[] = [];
let ownerTouched = false;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// La pastille « invité » entre dans le nom accessible de la ligne côté propriétaire.
const row = (page: Page, label: string) =>
  page.getByRole("checkbox", {
    name: new RegExp(`^${escape(label)}( ${fr.guest.badge})?$`),
  });

const quickField = (page: Page) =>
  page.getByRole("textbox", { name: fr.shopping.quickAdd.label });

// Bouton rond « Ajouter un article » (BRAIN-83) : seul sous 1024 px, où la saisie ne s'affiche qu'une fois ouvert.
const launcher = (page: Page) =>
  page.getByRole("button", { name: fr.shopping.quickAdd.open, exact: true });

// Sous 1024 px, ouvre la saisie par le bouton rond (masqué quand elle est déjà ouverte) ; dès 1024 px, le champ
// collant est toujours là. Rend le champ, focalisé.
async function focusQuickField(page: Page) {
  const narrow = (page.viewportSize()?.width ?? 1280) < 1024;
  if (narrow) {
    // Le bouton n'est là qu'une fois la liste affichée (voile de chargement) : attendre l'un ou l'autre.
    await expect(launcher(page).or(quickField(page))).toBeVisible();
    if (await launcher(page).isVisible()) await launcher(page).click();
  }
  await quickField(page).click();
  return quickField(page);
}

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
  await focusQuickField(page);
  await page.keyboard.type(label);
  await page.keyboard.press("Enter");
  await expect(row(page, label)).toBeVisible();
}

async function newGuest(
  browser: import("@playwright/test").Browser,
  page: Page,
  baseURL: string | undefined,
) {
  // Sans session : `browser.newContext` reprend le `storageState` du projet (BRAIN-75), l'invité serait connecté.
  const context = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
    locale: "fr-FR",
    viewport: page.viewportSize(),
  });
  guestContexts.push(context);
  return context.newPage();
}

// Écriture d'une Server Action (en-tête `next-action`) : un rechargement lancé avant sa réponse la coupe en vol.
const isActionWrite = (r: Response) =>
  r.request().method() === "POST" &&
  r.request().headers()["next-action"] !== undefined;

// Joue `act` puis attend la réponse de l'écriture qu'il déclenche.
// `bodyHas` : ne retenir que l'écriture dont la requête contient ce texte (le temps réel dégradé de l'invité en
// émet d'autres, qui ne prouvent rien).
async function afterWrite(
  page: Page,
  act: () => Promise<void>,
  bodyHas?: string,
): Promise<Response> {
  const done = page.waitForResponse(
    (r) =>
      isActionWrite(r) &&
      (bodyHas === undefined ||
        (r.request().postData() ?? "").includes(bodyHas)),
  );
  await act();
  return done;
}

async function addGuestItem(guest: Page, label: string) {
  // Noté dès l'ajout : un échec plus loin ne laisse pas l'article en base pour les tests suivants.
  ownerLabels.push(label);
  await focusQuickField(guest);
  await guest.keyboard.type(label);
  await guest.keyboard.press("Enter");
  await expect(row(guest, label)).toBeVisible();
}

// Nettoyage : contextes invités fermés, lien révoqué, articles de test supprimés (cochés vidés d'abord : un rayon
// tout coché est replié, ses lignes sont masquées). Le compte e2e ne porte aucune autre donnée de courses.
async function cleanUp(page: Page) {
  await Promise.all(guestContexts.splice(0).map((c) => c.close()));
  if (!ownerTouched) return;
  const labels = [...new Set(ownerLabels.splice(0))];
  // Un test interrompu peut laisser une navigation en cours (`ERR_ABORTED`) : rejouer l'ouverture.
  await expect(async () => {
    await page.goto("/lists/shopping");
  }).toPass({ timeout: 30_000 });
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
  // Suppression différée de 5 s côté client : la bulle disparaît dès que l'envoi PART, pas quand le serveur a
  // répondu. Compter les réponses des actions avant de recharger, sinon le rechargement coupe la dernière.
  let writes = 0;
  const countWrite = (r: Response) => {
    if (isActionWrite(r)) writes++;
  };
  page.on("response", countWrite);
  let removed = 0;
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
      removed++;
    }
  }
  await expect(page.getByTestId("removed-toast")).toBeHidden({
    timeout: 10_000,
  });
  await expect
    .poll(() => writes, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(removed);
  page.off("response", countWrite);
  await page.reload();
  for (const label of labels) await expect(row(page, label)).toHaveCount(0);
}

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
  browser,
  baseURL,
}) => {
  // Contexte vierge : la page du projet porte la session du compte e2e (BRAIN-75).
  const context = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  try {
    await page.goto("/lists/shopping");
    await expect(page).toHaveURL(/\/login/);
  } finally {
    await context.close();
  }
});

// Scénario 4, première moitié : lien, QR et Copier ; même lien à la réouverture (« le lendemain »).
test("@smoke la feuille Partager crée le lien, son QR et Copier, et les réaffiche à la réouverture", async ({
  page,
}) => {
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
  // Booléen : un échec n'affiche pas le jeton.
  expect((await linkPath(reopened)) === path, "même lien réaffiché").toBe(true);
  await expect(
    reopened.getByRole("img", { name: fr.shopping.share.qrAlt }),
  ).toBeVisible();
  await expect(reopened.getByText(fr.shopping.share.hidden)).toHaveCount(0);
});

// --- Page invitée (DATABASE_GUEST_URL) ----------------------------------------------------------------------

test.describe("page invitée", () => {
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

    await afterWrite(guest, () => addGuestItem(guest, bread));
    await afterWrite(guest, () => row(guest, milk).click());
    await expect(row(guest, milk)).toHaveAttribute("aria-checked", "true");

    await page.reload();
    await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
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

    // Clic seulement si la case n'est pas déjà cochée : un clic perdu avant la fin de l'hydratation est rejoué.
    await expect(async () => {
      if ((await row(page, butter).getAttribute("aria-checked")) !== "true")
        await row(page, butter).click();
      await expect(row(page, butter)).toHaveAttribute("aria-checked", "true", {
        timeout: 1_500,
      });
    }).toPass({ timeout: 15_000 });
    // L'enregistrement du coche est asynchrone : relire côté invité jusqu'à voir l'article coché.
    await expect(async () => {
      await guest.reload();
      await expect(row(guest, butter)).toHaveAttribute("aria-checked", "true", {
        timeout: 1_500,
      });
    }).toPass({ timeout: 15_000 });
  });

  // BRAIN-83, scénario 5 : même bouton rond sur /l/<jeton> (sans barre d'onglets) ; le focus revient au bouton.
  test("@mobile l'invité ajoute deux articles par le bouton rond, Fermer rend le focus au bouton", async ({
    page,
    browser,
    baseURL,
  }) => {
    await openOwnerList(page);
    await addOwnerItem(page, uniqueTitle("Base"));
    const { path } = await createLink(page);
    await page.keyboard.press("Escape");

    const guest = await newGuest(browser, page, baseURL);
    await guest.goto(path);
    await expect(quickField(guest)).toHaveCount(0);
    await launcher(guest).click();
    const input = quickField(guest);
    await expect(input).toBeFocused();
    for (const base of ["Thé", "Café"]) {
      const label = uniqueTitle(base);
      ownerLabels.push(label);
      await guest.keyboard.type(label);
      await guest.keyboard.press("Enter");
      await expect(row(guest, label)).toBeVisible();
      await expect(input).toHaveValue("");
      await expect(input).toBeFocused();
    }
    await guest
      .getByRole("button", { name: fr.shopping.quickAdd.close })
      .click();
    await expect(quickField(guest)).toHaveCount(0);
    await expect(launcher(guest)).toBeFocused();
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
    // Le titre de la page est le nom de la liste ; aucune navigation de l'app autour.
    await expect(guest.getByRole("navigation")).toHaveCount(0);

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
    expect(newPath === oldPath, "jeton régénéré").toBe(false);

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

  // BRAIN-107 [security] : la page de l'invité reste ouverte pendant la régénération ; son formulaire porte encore
  // l'ancien jeton. L'écriture est refusée par le serveur, et rien n'arrive dans la liste du propriétaire.
  test("régénérer le lien, puis ajouter avec l'ancien jeton : refusé, rien n'est écrit", async ({
    page,
    browser,
    baseURL,
  }) => {
    await openOwnerList(page);
    // Témoin : prouve que chaque relecture plus bas lit vraiment la liste (pas une page d'erreur).
    const witness = uniqueTitle("Témoin");
    await addOwnerItem(page, witness);
    const { dialog, path: oldPath } = await createLink(page);

    const guest = await newGuest(browser, page, baseURL);
    // Avec Ably (local), la régénération recharge d'elle-même la page de l'invité : on coupe le temps réel pour que
    // son formulaire garde l'ancien jeton, comme dans la CI (sans Ably) et comme chez un invité hors ligne.
    await guest.route(/ably/, (route) => route.abort());
    await guest.routeWebSocket(/ably/, (ws) => ws.close());
    await guest.goto(oldPath);
    await expect(row(guest, witness)).toBeVisible();

    await confirmAction(dialog, "regenerate");
    await expect(dialog.getByText(/\/l\//).first()).toBeVisible();
    const newPath = await linkPath(dialog);
    // Sans afficher les chemins : en cas d'échec, l'ancien jeton serait encore valide.
    expect(newPath === oldPath, "jeton régénéré").toBe(false);
    await page.keyboard.press("Escape");

    const refused = uniqueTitle("Interdit");
    // Marqué pour le nettoyage même si, par erreur, il était écrit.
    ownerLabels.push(refused);
    const answer = await afterWrite(
      guest,
      async () => {
        await focusQuickField(guest);
        await guest.keyboard.type(refused);
        await guest.keyboard.press("Enter");
      },
      refused,
    );
    // Le refus vient de l'écriture elle-même : l'écran « lien invalide » seul pourrait venir de la relecture qui suit
    // un ajout accepté. Booléen : un échec n'affiche pas le corps.
    expect(
      (await answer.text()).includes('"invalid-link"'),
      "écriture refusée par le serveur",
    ).toBe(true);
    // Refus : message « lien plus valide », ou page « lien invalide » après la relecture.
    await expect(
      guest
        .getByText(fr.guest.errors["invalid-link"])
        .or(guest.getByRole("heading", { name: fr.guest.invalid.title })),
    ).toBeVisible();

    // Rien dans la liste du propriétaire, même après relecture.
    await page.reload();
    await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
    await expect(row(page, witness)).toBeVisible();
    await expect(row(page, refused)).toHaveCount(0);

    // Le nouveau lien, lui, fonctionne (lecture seule ici).
    const fresh = await newGuest(browser, page, baseURL);
    const response = await fresh.goto(newPath);
    expect(response?.status()).toBe(200);
    await expect(row(fresh, witness)).toBeVisible();
    await expect(row(fresh, refused)).toHaveCount(0);
  });

  // --- Temps réel (Ably) : exclu en CI (@ably) -----------------------------------------------------------------------

  test.describe("temps réel @ably", () => {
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
