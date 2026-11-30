import { expect, test, type Locator, type Page } from "@playwright/test";

import fr from "../messages/fr.json";
import { signIn } from "./session";
import { switchSide, uniqueTitle } from "./todo";

// Courses, ajout rapide enchaîné (spec listes, « Ajout rapide »). Quatre articles saisis à la suite, sans
// quitter le champ : Entrée ajoute, vide et garde le focus. Jouable seulement sur une base migrée (tables
// `shopping_*`) ; le clavier d'iOS ne se vérifie que sur un iPhone.
test.use({ locale: "fr-FR" });

const created: string[] = [];

// Nettoyage : chaque article de test est supprimé par le menu de sa ligne (tâche 15). La suppression part 5 s après
// le clic (« Annuler » ; un second « Supprimer » envoie la précédente tout de suite) : on attend la fin du délai de
// la dernière, puis on recharge pour vérifier qu'elles sont bien parties.
test.afterEach(async ({ page }) => {
  const labels = [...new Set(created.splice(0))];
  if (labels.length === 0) return;
  await page.goto("/lists/shopping");
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
  // Un rayon tout coché est replié (lignes masquées, donc invisibles au nettoyage ci-dessous) : on vide les cochés
  // d'abord. Le compte e2e ne porte aucune autre donnée.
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
    // Un même libellé peut exister deux fois (scénario 2) : on supprime toutes les lignes.
    while (
      (await page.getByRole("checkbox", { name: label, exact: true }).count()) >
      0
    ) {
      await removeRow(page, label);
    }
  }
  await expect(removedToast(page)).toBeHidden({ timeout: 10_000 });
  // La suppression part après le délai d'annulation : un rechargement trop tôt revoit la ligne (CI lente, vu
  // le 2026-11-30). On recharge jusqu'à ce que l'enregistrement soit visible, au lieu d'un seul rechargement.
  await expect(async () => {
    await page.reload();
    for (const label of labels) {
      await expect(
        page.getByRole("checkbox", { name: label, exact: true }),
      ).toHaveCount(0, { timeout: 3_000 });
    }
  }).toPass({ timeout: 40_000 });
});

const removedToast = (page: Page) => page.getByTestId("removed-toast");

async function openItemMenu(page: Page, label: string) {
  await page
    .getByRole("button", {
      name: fr.shopping.itemMenu.trigger.replace("{label}", label),
    })
    .first()
    .click();
}

async function removeRow(page: Page, label: string) {
  const rows = page.getByRole("checkbox", { name: label, exact: true });
  const before = await rows.count();
  await openItemMenu(page, label);
  await page
    .getByRole("menuitem", { name: fr.shopping.itemMenu.remove })
    .click();
  await expect(rows).toHaveCount(before - 1);
}

const field = (page: Page) =>
  page.getByRole("textbox", { name: fr.shopping.quickAdd.label });

// Bouton rond « Ajouter un article » (BRAIN-83) : seul sous 1024 px, où la saisie ne s'affiche qu'une fois ouvert.
const launcher = (page: Page) =>
  page.getByRole("button", { name: fr.shopping.quickAdd.open, exact: true });

// Sous 1024 px, ouvre la saisie par le bouton rond (s'il est là : déjà ouverte, il est masqué) ; dès 1024 px, le
// champ collant est toujours présent. Rend le champ, focalisé.
async function focusField(page: Page) {
  const narrow = (page.viewportSize()?.width ?? 1280) < 1024;
  if (narrow) {
    // Le bouton n'est là qu'une fois la liste affichée (voile de chargement) : attendre l'un ou l'autre.
    await expect(launcher(page).or(field(page))).toBeVisible();
    if (await launcher(page).isVisible()) await launcher(page).click();
  }
  await field(page).click();
  return field(page);
}

test("@smoke ajout enchaîné de quatre articles, focus gardé", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  const input = await focusField(page);

  for (const base of ["Lait", "Pain", "Pommes", "Riz"]) {
    const label = uniqueTitle(base);
    created.push(label);
    await page.keyboard.type(label);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).toBeVisible();
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
    await expect(input).not.toHaveJSProperty("readOnly", true);
  }

  await page.reload();
  for (const label of created) {
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).toBeVisible();
  }
});

test("un champ vide n'ajoute rien", async ({ page }) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  // Compter après le voile de chargement, sinon la liste réelle arrive après le comptage.
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
  const before = await page.getByRole("checkbox").count();
  const input = await focusField(page);
  await page.keyboard.press("Enter");
  await expect(input).toBeFocused();
  await expect(page.getByRole("checkbox")).toHaveCount(before);
});

// Scénario 3 : régler l'ordre du magasin. « Surgelés » glissé en tête par sa poignée, ordre gardé après un
// rechargement. Souris ici ; l'appui long au doigt (250 ms) ne se vérifie que sur un iPhone.
// raccourci: l'ordre des rayons est une préférence de l'utilisateur de test, non remise à l'état d'avant — elle
// ne gêne aucun autre scénario (seul l'ordre d'affichage change).
const aisleHeadings = (page: Page) => page.locator("h2[id^='shopping-aisle-']");
const aisleHandle = (page: Page, key: keyof typeof fr.shopping.aisles) =>
  page.getByRole("button", {
    name: fr.shopping.aisleSort.handle.replace(
      "{aisle}",
      fr.shopping.aisles[key],
    ),
  });

async function scrollUntilGrabbable(
  page: Page,
  handle: Locator,
  neighbour: Locator,
) {
  await page.mouse.move(120, 400);
  for (let guard = 0; guard < 40; guard++) {
    const nb = await neighbour.boundingBox();
    const state = await handle.evaluate(
      (el, nbY) => {
        const r = el.getBoundingClientRect();
        const cx = r.x + r.width / 2;
        const cy = r.y + r.height / 2;
        if (cy < 0) return { kind: "above", cy };
        if (cy > innerHeight) return { kind: "below", cy };
        const hit = document.elementFromPoint(cx, cy);
        if (hit === null || !el.contains(hit)) {
          // Cachée par un élément fixe : en bas de fenêtre (champ collant, bouton rond, barre d'onglets), il faut
          // faire monter le contenu ; en haut (en-tête), le faire descendre.
          return {
            kind: cy > innerHeight / 2 ? "covered-bottom" : "covered-top",
            cy,
          };
        }
        // Saisissable. Près d'un bord, le défilement automatique du glisser (dnd-kit) ferait dépasser le voisin :
        // on ramène la poignée vers le milieu de la fenêtre si la page le permet.
        // Le voisin compte aussi : le glisser va jusqu'à lui.
        const span = nbY === null ? cy : (cy + nbY) / 2;
        const edge =
          Math.min(cy, nbY ?? cy) < innerHeight * 0.2 ||
          Math.max(cy, nbY ?? cy) > innerHeight * 0.75;
        return { kind: edge ? "edge" : "ok", cy: span, mid: innerHeight / 2 };
      },
      nb === null ? null : nb.y + nb.height / 2,
    );
    if (state.kind === "ok") return;
    if (state.kind === "edge") {
      const before = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, Math.round(state.cy - (state.mid ?? 0)));
      await page.waitForTimeout(350);
      // Page en butée : la poignée reste où elle est, c'est le mieux qu'on puisse faire.
      if ((await page.evaluate(() => scrollY)) === before) return;
      continue;
    }
    // Poignée cachée ou hors écran : un cran de molette dans le sens qui la dégage.
    await page.mouse.wheel(
      0,
      state.kind === "below" || state.kind === "covered-bottom" ? 150 : -150,
    );
    await page.waitForTimeout(350);
  }
  throw new Error("poignée de rayon jamais atteignable en défilant");
}

// Un cran à la fois, vers le rayon voisin : à 390 px la page est plus haute que la fenêtre, le bord de liste n'est
// pas à l'écran en même temps que la poignée, mais le voisin l'est (une ligne par rayon).
async function dragHandle(
  page: Page,
  key: keyof typeof fr.shopping.aisles,
  toward: "top" | "bottom",
) {
  const headings = aisleHeadings(page);
  const handle = aisleHandle(page, key);
  const target = fr.shopping.aisles[key];
  for (let guard = 0; guard < 12; guard++) {
    const texts = await headings.allTextContents();
    const index = texts.indexOf(target);
    const next = toward === "top" ? index - 1 : index + 1;
    if (index < 0 || next < 0 || next >= texts.length) return;
    // Comme un utilisateur : molette jusqu'à ce que la poignée soit sous le doigt (ni hors écran, ni sous le bouton
    // rond ou la barre d'onglets), sans aucun défilement programmatique.
    await scrollUntilGrabbable(page, handle, headings.nth(next));
    const neighbour = await headings.nth(next).boundingBox();
    const handleBox = await handle.boundingBox();
    if (!handleBox || !neighbour)
      throw new Error("rayon introuvable à l'écran");
    const startX = handleBox.x + handleBox.width / 2;
    const startY = handleBox.y + handleBox.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    // Plus de 4 px d'abord : le capteur souris s'active, puis le rayon suit jusqu'au voisin.
    await page.mouse.move(startX, startY + (toward === "top" ? -8 : 8), {
      steps: 4,
    });
    await page.mouse.move(
      startX,
      toward === "top" ? neighbour.y - 10 : neighbour.y + 40,
      { steps: 12 },
    );
    await page.mouse.up();
    await expect
      .poll(async () => (await headings.allTextContents()).indexOf(target))
      .toBe(next);
  }
}

test("l'ordre des rayons glissé est gardé après rechargement", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  for (const base of ["Pommes", "Pizza surgelée"]) {
    const label = uniqueTitle(base);
    created.push(label);
    await focusField(page);
    await page.keyboard.type(label);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).toBeVisible();
  }
  const frozen = fr.shopping.aisles.frozen;
  const names = async () => aisleHeadings(page).allTextContents();

  // Départ propre : « Surgelés » n'est pas déjà en tête (essai précédent).
  if ((await names())[0] === frozen) {
    await dragHandle(page, "frozen", "bottom");
    await expect.poll(async () => (await names())[0]).not.toBe(frozen);
  }

  await dragHandle(page, "frozen", "top");
  await expect.poll(async () => (await names())[0]).toBe(frozen);

  // Plusieurs glissers = plusieurs enregistrements : recharger avant le dernier ferait lire l'ancien ordre
  // (gotchas) → on relit après rechargement jusqu'à l'ordre attendu.
  await expect
    .poll(async () => {
      await page.reload();
      return (await names())[0];
    })
    .toBe(frozen);
});

// Scénario 2 : corriger un classement. Un article inconnu atterrit en Divers ; Antoine le passe dans « Épicerie
// salée » par le menu de sa ligne (feuille « Changer de rayon ») ; il le retape à l'identique : il atterrit en
// « Épicerie salée » (correction mémorisée par libellé normalisé complet).
const aisleSection = (page: Page, key: keyof typeof fr.shopping.aisles) =>
  page.getByRole("region", { name: fr.shopping.aisles[key] });

test("changer un article de rayon mémorise la correction", async ({ page }) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  const label = uniqueTitle("Truc inconnu");
  created.push(label);
  const add = async () => {
    await focusField(page);
    await page.keyboard.type(label);
    await page.keyboard.press("Enter");
  };

  await add();
  await expect(
    aisleSection(page, "other").getByRole("checkbox", {
      name: label,
      exact: true,
    }),
  ).toBeVisible();

  await openItemMenu(page, label);
  await page
    .getByRole("menuitem", { name: fr.shopping.itemMenu.moveAisle })
    .click();
  const sheet = page.getByRole("dialog", { name: fr.shopping.moveAisle.title });
  await sheet
    .getByRole("button", { name: fr.shopping.aisles.pantrySavory })
    .click();
  await expect(sheet).toBeHidden();
  await expect(
    aisleSection(page, "pantrySavory").getByRole("checkbox", {
      name: label,
      exact: true,
    }),
  ).toBeVisible();

  // Retapé à l'identique : même rayon, sans nouvelle correction.
  await add();
  await expect(
    aisleSection(page, "pantrySavory").getByRole("checkbox", {
      name: label,
      exact: true,
    }),
  ).toHaveCount(2);
  await expect(
    aisleSection(page, "other").getByRole("checkbox", {
      name: label,
      exact: true,
    }),
  ).toHaveCount(0);
});

// « Vider les cochés » : la confirmation précède la suppression, puis seuls les cochés partent.
test("@smoke vider les cochés demande confirmation puis ne supprime que les cochés", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  const done = uniqueTitle("Coché");
  const kept = uniqueTitle("Gardé");
  created.push(done, kept);
  for (const label of [done, kept]) {
    await focusField(page);
    await page.keyboard.type(label);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).toBeVisible();
  }
  await page.getByRole("checkbox", { name: done, exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: done, exact: true }),
  ).toHaveAttribute("aria-checked", "true");

  await page.getByRole("button", { name: /^Vider les cochés/ }).click();
  const dialog = page.getByRole("dialog", {
    name: fr.shopping.clearChecked.title,
  });
  await expect(dialog).toBeVisible();
  // Le dialogue modal rend le fond inerte (masqué pour l'arbre d'accessibilité) : includeHidden.
  await expect(
    page.getByRole("checkbox", {
      name: done,
      exact: true,
      includeHidden: true,
    }),
  ).toBeAttached();

  await dialog
    .getByRole("button", { name: fr.shopping.clearChecked.confirm })
    .click();
  await expect(
    page.getByRole("checkbox", { name: done, exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("checkbox", { name: kept, exact: true }),
  ).toBeVisible();
});

// Scénario 1 : courses au supermarché. Quatre articles à la suite sans quitter le champ (le clavier ne se ferme
// pas : seul un iPhone le prouve), rangés seuls ; trois cochés descendent barrés ; « Vider les cochés » les
// supprime après confirmation.
// raccourci: libellés nus (« lait », « déo »…), car le classement lit le mot et un suffixe unique le dégraderait —
// le nettoyage de fin de test supprime toutes les lignes de même libellé du compte e2e, sans autre donnée réelle.
test("courses au supermarché : ajout enchaîné, rangement, cochés en bas, vider", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  const unknown = uniqueTitle("Truc inconnu");
  const labels = ["lait", "2 yaourts", "déo", unknown];
  created.push(...labels);

  const input = await focusField(page);
  for (const label of labels) {
    await page.keyboard.type(label);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }).first(),
    ).toBeVisible();
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
  }

  const inAisle = (key: keyof typeof fr.shopping.aisles, label: string) =>
    aisleSection(page, key)
      .getByRole("checkbox", { name: label, exact: true })
      .first();
  await expect(inAisle("dairyEggs", "lait")).toBeVisible();
  await expect(inAisle("dairyEggs", "2 yaourts")).toBeVisible();
  await expect(inAisle("hygiene", "déo")).toBeVisible();
  await expect(inAisle("other", unknown)).toBeVisible();

  // Trois cochés : barrés sur place au tap ; l'ordre ne change qu'après 600 ms sans nouveau tap ; aucun rayon ne se
  // replie de lui-même (le rayon « Hygiène » est tout coché, ses lignes restent visibles).
  const dairy = aisleSection(page, "dairyEggs");
  await dairy
    .getByRole("checkbox", { name: "lait", exact: true })
    .first()
    .click();
  await dairy
    .getByRole("checkbox", { name: "2 yaourts", exact: true })
    .first()
    .click();
  await aisleSection(page, "hygiene")
    .getByRole("checkbox", { name: "déo", exact: true })
    .first()
    .click();
  for (const [key, label] of [
    ["dairyEggs", "lait"],
    ["dairyEggs", "2 yaourts"],
    ["hygiene", "déo"],
  ] as const) {
    const row = inAisle(key, label);
    await expect(row).toHaveAttribute("aria-checked", "true");
    await expect(row).toHaveCSS("text-decoration-line", /line-through/);
  }
  await expect(inAisle("other", unknown)).toHaveAttribute(
    "aria-checked",
    "false",
  );
  // Après le délai, les cochés sont toujours là (pas de repli automatique) ; le bouton de repli est absent.
  await page.waitForTimeout(800);
  await expect(inAisle("hygiene", "déo")).toBeVisible();
  await expect(
    // Le bouton de repli est dans l'en-tête (h2) ; la poignée de déplacement porte aussi le nom du rayon.
    aisleSection(page, "hygiene")
      .getByRole("heading", { level: 2 })
      .getByRole("button"),
  ).toHaveCount(0);

  await page.getByRole("button", { name: /^Vider les cochés/ }).click();
  await page
    .getByRole("dialog", { name: fr.shopping.clearChecked.title })
    .getByRole("button", { name: fr.shopping.clearChecked.confirm })
    .click();
  for (const label of ["lait", "2 yaourts", "déo"]) {
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).toHaveCount(0);
  }
  await expect(inAisle("other", unknown)).toBeVisible();
});

// Scénario 12 : côté Pro, l'onglet « Listes » disparaît et la tuile Courses n'est pas affichée. Le côté est une
// préférence du compte e2e : remis en Privé à la fin, même après un échec.
test("côté Pro : pas d'onglet Listes ni de tuile Courses", async ({ page }) => {
  try {
    await signIn(page);
    await page.goto("/dashboard");
    const nav = page.getByRole("navigation", { name: fr.shell.navigation });
    await expect(nav.getByRole("link", { name: fr.shell.lists })).toBeVisible();
    await expect(page.getByTestId("tile-shopping")).toBeVisible();

    await switchSide(page, "pro");
    // Le côté est posé par une Server Action : attendre le cookie avant de recharger (gotchas).
    await expect
      .poll(
        async () =>
          (await page.context().cookies()).find((c) => c.name === "bmb_side")
            ?.value,
      )
      .toBe("pro");
    await page.reload();
    await expect(nav.getByRole("link", { name: fr.shell.lists })).toHaveCount(
      0,
    );
    await expect(page.getByTestId("tile-shopping")).toHaveCount(0);
  } finally {
    await page.goto("/dashboard");
    await switchSide(page, "private");
  }
});

// Champ collant (décision du 2026-11-28) : liste vide ou courte, le champ est en bas, juste au-dessus de la barre
// d'onglets (390 px) ou du bas de page (1280 px) ; la bulle « Article supprimé » ne le recouvre jamais, avec ou
// sans ligne d'erreur. Réserve de la barre d'onglets : 74 + 26 + 16 px (`--tabbar-reserve`, globals.css).
const TABBAR_RESERVE = 116;
// `--space-page` dès 1024 px : clamp(14px, 2.4vw, 36px) (globals.css), soit 30,72 px à 1280 px.
const pageMargin = (width: number) => Math.min(36, Math.max(14, 0.024 * width));

const stickyForm = (page: Page) =>
  page.locator("form").filter({ has: field(page) });

async function expectFieldAtBottom(page: Page, gap: number) {
  const box = await stickyForm(page).boundingBox();
  const height = page.viewportSize()?.height ?? 0;
  expect(box).not.toBeNull();
  if (box)
    expect(Math.abs(box.y + box.height - (height - gap))).toBeLessThan(6);
}

for (const { name, width, height, gap } of [
  { name: "390 px", width: 390, height: 844, gap: TABBAR_RESERVE },
  { name: "1280 px", width: 1280, height: 800, gap: pageMargin(1280) },
]) {
  test(`saisie en bas et bulle au-dessus, erreur comprise (${name})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await signIn(page);
    await page.goto("/lists/shopping");
    // Sous 1024 px la saisie est ouverte par le bouton rond (fixe, même réserve de barre d'onglets).
    await focusField(page);
    await expectFieldAtBottom(page, gap);

    const label = uniqueTitle("Sel");
    created.push(label);
    await focusField(page);
    await page.keyboard.type(label);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).toBeVisible();
    await expectFieldAtBottom(page, gap);

    await openItemMenu(page, label);
    await page
      .getByRole("menuitem", { name: fr.shopping.itemMenu.remove })
      .click();
    await expect(removedToast(page)).toBeVisible();

    // Une ligne d'erreur : l'envoi échoue (réseau coupé), la saisie est gardée.
    await page.route("**/lists/shopping", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await focusField(page);
    await page.keyboard.type(uniqueTitle("Poivre"));
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("alert").filter({ hasText: fr.shopping.list.notSaved }),
    ).toBeVisible();

    const toast = await removedToast(page).boundingBox();
    const form = await stickyForm(page).boundingBox();
    expect(toast).not.toBeNull();
    expect(form).not.toBeNull();
    if (toast && form)
      expect(toast.y + toast.height).toBeLessThanOrEqual(form.y);
    await page.unroute("**/lists/shopping");
  });
}

// BRAIN-83, scénarios 3 et 4 (mobile) : bouton rond « Ajouter un article » sous 1024 px. Le clavier d'iOS ne se
// juge que sur un iPhone ; ici le focus, le vidage du champ et le retour du focus au bouton.
test("@mobile bouton rond : trois articles enchaînés, Fermer rend le focus au bouton", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
  await expect(field(page)).toHaveCount(0);

  await launcher(page).click();
  const input = field(page);
  await expect(input).toBeFocused();
  for (const base of ["Lait", "Pain", "Oeufs"]) {
    const label = uniqueTitle(base);
    created.push(label);
    await page.keyboard.type(label);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).toBeVisible();
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
  }

  await page.getByRole("button", { name: fr.shopping.quickAdd.close }).click();
  await expect(field(page)).toHaveCount(0);
  await expect(launcher(page)).toBeVisible();
  await expect(launcher(page)).toBeFocused();
});

test("@mobile liste plus haute que l'écran : le dernier article reste au-dessus du bouton rond", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
  await launcher(page).click();
  const viewportHeight = page.viewportSize()?.height ?? 0;
  const tall = () =>
    page.evaluate(
      (h) => document.documentElement.scrollHeight > h + 150,
      viewportHeight,
    );
  // Articles ajoutés jusqu'à ce que la page défile (jamais plus de 16 : borne du test).
  for (let i = 0; i < 16 && !(await tall()); i++) {
    const label = uniqueTitle(`Haut${i}`);
    created.push(label);
    await page.keyboard.type(label);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).toBeVisible();
  }
  expect(await tall()).toBe(true);
  await page.getByRole("button", { name: fr.shopping.quickAdd.close }).click();
  await expect(launcher(page)).toBeVisible();

  // Vraie molette : un défilement sans geste ne cache pas la barre (VoiceOver).
  await page.mouse.move(120, 400);
  await page.mouse.wheel(0, 100000);
  // La barre d'onglets se cache au défilement : le bouton rond descend avec elle, laisser finir sa transition.
  await expect
    .poll(async () => launcher(page).getAttribute("data-tabbar-hidden"))
    .toBe("true");
  await page.waitForTimeout(400);
  const last = await page.getByRole("checkbox").last().boundingBox();
  const fab = await launcher(page).boundingBox();
  expect(last).not.toBeNull();
  expect(fab).not.toBeNull();
  if (last && fab) expect(last.y + last.height).toBeLessThanOrEqual(fab.y);
});

test("@mobile liste de 19 articles défilée tout en bas : la barre reste cachée (BRAIN-83)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto("/lists/shopping");
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
  await launcher(page).click();
  for (let i = 0; i < 19; i++) {
    const label = uniqueTitle(`Bas${i}`);
    created.push(label);
    await page.keyboard.type(label);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).toBeVisible();
  }
  await page.getByRole("button", { name: fr.shopping.quickAdd.close }).click();
  await expect(launcher(page)).toBeVisible();

  await page.mouse.move(120, 400);
  await page.mouse.wheel(0, 100000);
  await expect(page.locator("[data-tab-bar]")).toHaveAttribute(
    "data-hidden",
    "true",
  );
  // Aucune remontée : la page, en bas, ne doit ni rebondir ni changer de hauteur au point de rendre la barre.
  const seen = await page.evaluate(
    () =>
      new Promise<boolean[]>((resolve) => {
        const bar = document.querySelector("[data-tab-bar]");
        const states: boolean[] = [];
        const id = setInterval(
          () => states.push(bar?.getAttribute("data-hidden") === "true"),
          100,
        );
        setTimeout(() => {
          clearInterval(id);
          resolve(states);
        }, 2000);
      }),
  );
  expect(seen.every(Boolean)).toBe(true);
});

test("@mobile la bulle « Article supprimé » se pose 12 px au-dessus du bouton rond, barre visible puis cachée", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
  await launcher(page).click();
  const label = uniqueTitle("Bulle");
  created.push(label);
  await page.keyboard.type(label);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("checkbox", { name: label, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: fr.shopping.quickAdd.close }).click();
  await expect(launcher(page)).toBeVisible();

  await openItemMenu(page, label);
  await page
    .getByRole("menuitem", { name: fr.shopping.itemMenu.remove })
    .click();
  await expect(removedToast(page)).toBeVisible();
  const gap = async () => {
    const toast = await removedToast(page).boundingBox();
    const fab = await launcher(page).boundingBox();
    if (!toast || !fab) throw new Error("bulle ou bouton introuvable");
    return fab.y - (toast.y + toast.height);
  };
  // Barre visible : la bulle est juste au-dessus du bouton (12 px d'air, jamais recouvert).
  // (la bulle finit de descendre de la saisie fermée vers le bouton : on attend la fin de la transition)
  await expect.poll(gap).toBeCloseTo(12, 0);

  // Barre cachée (page rendue longue par une cale, vraie molette) : la bulle descend avec le bouton.
  await page.evaluate(() => {
    const spacer = document.createElement("div");
    spacer.style.setProperty("height", "3000px");
    document.body.append(spacer);
  });
  await page.mouse.move(120, 400);
  await page.mouse.wheel(0, 300);
  await expect
    .poll(async () => launcher(page).getAttribute("data-tabbar-hidden"))
    .toBe("true");
  await expect.poll(gap).toBeCloseTo(12, 0);
});

test("@desktop ordinateur : champ collant présent, pas de bouton rond", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/shopping");
  await expect(field(page)).toBeVisible();
  await expect(launcher(page)).toHaveCount(0);
});
