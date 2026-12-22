import { expect, test, type Page } from "./fixtures";

import fr from "../messages/fr.json";
import { probeRemoteImage, watchCspViolations } from "./csp";
import { credentials, signIn } from "./session";
import { switchSide, uniqueTitle } from "./todo";

// Wishlist (spec listes, scénario 8 « Wishlist avec lien »). Jouable seulement sur une base migrée jusqu'à 0016
// (tables `wishlist_items`, `list_categories`). La page s'ouvre par l'URL directe : la CSP `img-src https:` est
// celle du document chargé (rechargement complet, tâche 44).
// Image distante : l'aperçu côté serveur n'atteint que des https publics sur le port 443 (garde SSRF, tâches 40
// et 41), jamais un serveur local ; et aucune image ne se saisit à la main. Les e2e n'ont pas d'accès à la base
// pour poser `image_url` : la CSP est donc prouvée sur le document réel par une image injectée (`probeRemoteImage`,
// e2e/csp.ts) vers un hôte factice dont la requête est interceptée (PNG en mémoire, aucun réseau). Ce qui est
// prouvé : `img-src https:` sur le document de la section `/lists/*`, aucun `Referer` envoyé.
// raccourci: la chaîne aperçu serveur → `image_url` → `<img>` n'est pas jouée de bout en bout — quand un accès de
// test à la base existe ; `WishlistImage.test.tsx` verrouille `referrerpolicy="no-referrer"`, `loading="lazy"`, le repli.
test.use({ locale: "fr-FR" });

const created: string[] = [];

async function expectRemoteImageAllowed(page: Page) {
  const probe = await probeRemoteImage(page);
  expect(probe.loaded).toBe(true);
  expect(probe.violated).toBe(false);
  expect(probe.requests).toBe(1);
  // Referrer-Policy: no-referrer sur /lists/wishlist : le site de l'image ne sait pas d'où l'on vient.
  expect(probe.referers).toEqual([]);
}

// Témoin positif : la même sonde avec `referrerPolicy = "unsafe-url"` fait apparaître un Referer, donc
// « aucun Referer » ci-dessus ne peut pas être vert par accident (interception qui ne lirait pas l'en-tête).
async function expectRefererWitness(page: Page) {
  const probe = await probeRemoteImage(page, { referrerPolicy: "unsafe-url" });
  expect(probe.loaded).toBe(true);
  expect(probe.referers).toHaveLength(1);
  expect(probe.referers[0]).toContain("/lists/wishlist");
}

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
  fields: {
    title: string;
    link?: string;
    brand?: string;
    price?: string;
    priority?: string;
  },
) {
  const f = form(page);
  if (fields.link) {
    await f.getByLabel(fr.wishlist.form.linkLabel).fill(fields.link);
    // Sortie du champ : l'aperçu part (refusé ou sans image pour un lien local) ; jamais bloquant.
    await f.getByLabel(fr.wishlist.form.titleLabel).click();
  }
  await f.getByLabel(fr.wishlist.form.titleLabel).fill(fields.title);
  if (fields.brand)
    await f.getByLabel(fr.wishlist.form.brandLabel).fill(fields.brand);
  if (fields.price)
    await f.getByLabel(fr.wishlist.form.priceLabel).fill(fields.price);
  if (fields.priority) {
    // Le vrai geste : toucher l'étiquette (le radio est un point de 1 px, `sr-only`, qu'un clic forcé vise à
    // l'aveugle : à 390 px ce point est sous la barre d'onglets, le clic tombait sur la barre).
    await f.getByText(fields.priority, { exact: true }).click();
    await expect(f.getByRole("radio", { name: fields.priority })).toBeChecked();
  }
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
  // Dans la page seulement : l'annonceur de routes de Next (`next-route-announcer`, hors de <main>) porte un
  // role="alert" vide dès la première navigation douce, et n'est pas un message de l'app.
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await expect(row.locator("img")).toHaveCount(0);
  await expect(
    row.getByRole("link", {
      name: fr.wishlist.list.openLink.replace("{title}", title),
    }),
  ).toHaveAttribute("rel", "noopener noreferrer");
});

test("variante : la marque saisie à la main s'affiche sur la ligne, et disparaît quand on la vide", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/wishlist");
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  const title = uniqueTitle("Marque");
  created.push(title);

  await addWish(page, { title, brand: "Nike" });

  const row = rowOf(page, title);
  await expect(row).toBeVisible();
  await expect(row).toContainText("Nike");

  await page
    .getByRole("button", {
      name: fr.wishlist.itemMenu.trigger.replace("{title}", title),
    })
    .click();
  await page.getByRole("menuitem", { name: fr.wishlist.itemMenu.edit }).click();
  const dialog = page.getByRole("dialog", { name: fr.wishlist.edit.title });
  const brandField = dialog.getByLabel(fr.wishlist.form.brandLabel);
  await expect(brandField).toHaveValue("Nike");
  await brandField.fill("");
  await dialog.getByRole("button", { name: fr.wishlist.form.save }).click();
  await expect(dialog).toHaveCount(0);

  await expect(rowOf(page, title)).toBeVisible();
  await expect(rowOf(page, title)).not.toContainText("Nike");
  await page.reload();
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  await expect(rowOf(page, title)).toBeVisible();
  await expect(rowOf(page, title)).not.toContainText("Nike");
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
    .getByRole("button", {
      name: fr.categories.manager.removeConfirm,
      exact: true,
    })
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

    renamed = true; // avant l'appel : un renommage enregistré puis un échec d'attente doit être défait
    await renameCategory(page, tech, "Électronique");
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
      .getByRole("button", {
        name: fr.categories.manager.removeConfirm,
        exact: true,
      })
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
    if (
      renamed &&
      (await categoryRowButton(
        page,
        fr.categories.manager.rename,
        "Électronique",
      ).count()) > 0
    ) {
      await renameCategory(page, "Électronique", tech);
    }
  }
});

// Scénario 10 « Bucket List » : « Voir les aurores boréales » (Voyages, date dans 2 ans) est ajoutée puis cochée :
// elle passe dans « Faits » (section repliée). Mobile : oui (le projet mobile rejoue ce fichier à 390 px).
// Jouable seulement sur une base migrée jusqu'à 0016 (`bucket_items`, `list_categories`) ; l'élément de test est
// supprimé par le menu de sa ligne, même après un échec.
const createdBucket: string[] = [];

test.afterEach(async ({ page }) => {
  const titles = [...new Set(createdBucket.splice(0))];
  if (titles.length === 0) return;
  await page.goto("/lists/bucket");
  await expect(page.getByTestId("bucket-frost")).toHaveCount(0);
  const done = page.getByRole("button", { name: fr.bucket.list.doneTitle });
  if (
    (await done.count()) > 0 &&
    (await done.getAttribute("aria-expanded")) === "false"
  ) {
    await done.click();
  }
  for (const title of titles) {
    const rows = page.getByRole("checkbox", { name: title, exact: true });
    while ((await rows.count()) > 0) {
      const before = await rows.count();
      await page
        .getByRole("button", {
          name: fr.bucket.itemMenu.trigger.replace("{title}", title),
        })
        .first()
        .click();
      await page
        .getByRole("menuitem", { name: fr.bucket.itemMenu.remove })
        .click();
      await page
        .getByRole("dialog", { name: fr.bucket.remove.title })
        .getByRole("button", { name: fr.bucket.remove.confirm })
        .click();
      await expect(rows).toHaveCount(before - 1);
    }
  }
});

test("une envie de vie avec catégorie et date : cochée, elle passe dans « Faits »", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  await signIn(page);
  await page.goto("/lists/bucket");
  await expect(page.getByTestId("bucket-frost")).toHaveCount(0);
  const title = uniqueTitle("Voir les aurores boréales");
  createdBucket.push(title);
  const now = new Date();
  const due = `${now.getUTCFullYear() + 2}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(now.getUTCDate() > 28 ? 28 : now.getUTCDate()).padStart(2, "0")}`;
  const [year, month, day] = due.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  // Même formatage que l'écran : jour calendaire, sans fuseau.
  const shown = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));

  const f = page.locator("form[data-bucket-form='add']");
  await f.getByLabel(fr.bucket.form.titleLabel).fill(title);
  await f
    .getByLabel(fr.bucket.form.categoryLabel)
    .selectOption({ label: fr.categories.base.bucket.travel });
  await f.getByLabel(fr.bucket.form.dueLabel).fill(due);
  await f.getByRole("button", { name: fr.bucket.form.submit }).click();

  const row = rowOf(page, title);
  await expect(row).toBeVisible();
  await expect(row).toContainText(fr.categories.base.bucket.travel);
  await expect(row).toContainText(shown);
  await expect(row).not.toContainText(fr.bucket.list.overdue);
  await expect(f.getByLabel(fr.bucket.form.titleLabel)).toHaveValue("");

  await page.getByRole("checkbox", { name: title, exact: true }).click();

  // Après le délai de 600 ms, la ligne quitte « À faire » ; la section « Faits » est repliée.
  await expect(
    page.getByRole("checkbox", { name: title, exact: true }),
  ).toHaveCount(0);
  const toggle = page.getByRole("button", { name: fr.bucket.list.doneTitle });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(
    page.getByRole("checkbox", { name: title, exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await page.reload();
  await page.getByRole("button", { name: fr.bucket.list.doneTitle }).click();
  await expect(
    page.getByRole("checkbox", { name: title, exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  expect(violations).toEqual([]);
});

// Navigation (tâche 48, révisée par listes-navigation) : le contrôle segmenté reste dans la section `/lists/*`
// (`next/link`, sans rechargement) ; la tuile du tableau de bord y entre par un `<a>` simple (rechargement complet).
// Preuve : un repère posé sur `window` avant le clic survit (contrôle) ou disparaît (tuile).
// L'image affichée (serveur d'image local) est prévue à la tâche 49, avec un accès de test à la base.
test("/lists/shopping → contrôle segmenté → Wishlist, sans rechargement, sans violation de CSP", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  await signIn(page);
  await page.goto("/lists/shopping");
  const nav = page.getByRole("navigation", { name: fr.listsNav.label });
  await expect(
    nav.getByRole("link", { name: fr.listsNav.shopping }),
  ).toHaveAttribute("aria-current", "page");
  await page.evaluate(() => {
    (window as unknown as { __marker?: number }).__marker = 1;
  });

  await nav.getByRole("link", { name: fr.listsNav.wishlist }).click();

  await expect(page).toHaveURL(/\/lists\/wishlist$/);
  await expect(
    page.getByRole("heading", { level: 1, name: fr.wishlist.title }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: fr.listsNav.label })
      .getByRole("link", { name: fr.listsNav.wishlist }),
  ).toHaveAttribute("aria-current", "page");
  expect(
    await page.evaluate(
      () => (window as unknown as { __marker?: number }).__marker,
    ),
  ).toBe(1);
  // La CSP de la section est la même sur toutes les listes : une image https (interceptée) s'affiche.
  await expectRemoteImageAllowed(page);
  expect(violations).toEqual([]);
});

test("tuile Wishlist du tableau de bord → Wishlist, par rechargement complet", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/dashboard");
  const tile = page.getByTestId("tile-wishlist");
  await expect(tile).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { __marker?: number }).__marker = 1;
  });

  await tile.getByRole("link").click();

  await expect(page).toHaveURL(/\/lists\/wishlist$/);
  await expect(
    page.getByRole("heading", { level: 1, name: fr.wishlist.title }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { __marker?: number }).__marker,
    ),
  ).toBeUndefined();
  await expectRemoteImageAllowed(page);
});

// CSP de section (listes-navigation) : `img-src https:` sur toute la section `/lists/*`. Image injectée vers un
// hôte factice, requête interceptée (aucun réseau) : acceptée sur Wishlist, Bucket List et Courses, sans Referer.
test("une image https s'affiche sur /lists/wishlist, sans Referer, et aussi sur Courses et Bucket List", async ({
  page,
}) => {
  await signIn(page);

  await page.goto("/lists/wishlist");
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  await expectRemoteImageAllowed(page);
  await expectRefererWitness(page);

  await page.goto("/lists/bucket");
  await expect(page.getByTestId("bucket-frost")).toHaveCount(0);
  await expectRemoteImageAllowed(page);

  await page.goto("/lists/shopping");
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
  await expectRemoteImageAllowed(page);
});

// Session expirée sur la Wishlist (modèle : session-expiree.spec.ts) : l'action renvoie vers
// /login?next=/lists/wishlist ; après connexion, la page est RECHARGÉE (window.location.replace, pas un redirect
// d'action) et porte la CSP `https:`. Un marqueur posé sur `window` disparaît : preuve du rechargement complet.
// Ordinateur seulement (le sélecteur de côté est dans la barre latérale), comme session-expiree.spec.ts.
test.describe("session expirée", { tag: "@desktop" }, () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("sur la Wishlist : connexion, retour par rechargement complet, image https affichée", async ({
    page,
    context,
  }) => {
    await signIn(page);
    await page.goto("/lists/wishlist");
    await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
    await context.clearCookies({ name: /^__Secure-neon-auth\./ });
    // Une action serveur sans session renvoie vers /login (QA-1) : basculer le côté en est une.
    await page
      .getByRole("group", { name: fr.shell.side.label })
      .getByRole("button", { name: fr.shell.side.pro })
      .click();
    await expect(page).toHaveURL(/\/login\?next=%2Flists%2Fwishlist$/);
    // L'URL change d'abord côté client, dans le document de la Wishlist ; sortir de la section `/lists/*` fait
    // ensuite recharger la page (CspSectionGuard). Le document rechargé porte la section `default` : agir avant,
    // c'est agir dans un document qui va disparaître (BRAIN-127).
    await expect(page.locator("html")).toHaveAttribute(
      "data-csp-section",
      "default",
    );
    await page.waitForLoadState("load");

    await page.evaluate(() => {
      (window as unknown as { __marker?: number }).__marker = 1;
    });
    const { email, password } = credentials();
    await page.getByLabel(fr.auth.login.email).fill(email);
    await page.getByLabel(fr.auth.login.password).fill(password);
    await page.getByRole("button", { name: fr.auth.login.submit }).click();

    await expect(page).toHaveURL(/\/lists\/wishlist$/);
    await expect(
      page.getByRole("heading", { level: 1, name: fr.wishlist.title }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => (window as unknown as { __marker?: number }).__marker,
      ),
    ).toBeUndefined();
    await expectRemoteImageAllowed(page);
  });
});

// Scénario 12 « Côté Pro » (partie Wishlist) : en Pro, l'onglet « Listes » disparaît et la tuile Wishlist n'est
// pas affichée ; côté Privé elle l'est. Le côté est une préférence du compte e2e : remis en Privé en `finally`.
test("côté Pro : pas de tuile Wishlist", async ({ page }) => {
  try {
    await signIn(page);
    await page.goto("/dashboard");
    await expect(page.getByTestId("tile-wishlist")).toBeVisible();

    await switchSide(page, "pro");
    await expect
      .poll(
        async () =>
          (await page.context().cookies()).find((c) => c.name === "bmb_side")
            ?.value,
      )
      .toBe("pro");
    await page.reload();
    await expect(page.getByTestId("tile-wishlist")).toHaveCount(0);
    // Les écrans eux-mêmes ne sont pas du côté Pro : renvoi vers l'accueil.
    for (const path of ["/lists/wishlist", "/lists/bucket"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/dashboard$/);
    }
  } finally {
    await page.goto("/dashboard");
    await switchSide(page, "private");
  }
});
