// Captures des écrans de BRAIN-77 (mode sombre) à 390 px, dans les deux thèmes.
//
// Usage : serveur de production lancé (`pnpm build && pnpm exec next start -p <port libre>`), puis
//   THEME_BASE_URL=http://localhost:<port> pnpm exec tsx scripts/theme-screenshots.mts
// Compte e2e dédié (E2E_USER_EMAIL, E2E_USER_PASSWORD du `.env`), base `dev` : les données de démonstration créées
// (tâches, articles, envies, lien de partage) sont retirées en fin de passage, même après un échec.
// Sortie : qa-screenshots/theme/{light,dark}/*.png (dossier gitignoré). Le jeton du lien de partage n'est jamais écrit.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { chromium, expect, type Browser, type Page } from "@playwright/test";

import fr from "../messages/fr.json" with { type: "json" };
import { credentials, signIn } from "../e2e/session";
import {
  detailDialog,
  openQuickAdd,
  quickAddTask,
  setBoardPreferences,
  setTaskPriority,
  takeQuickAdded,
  trashTasks,
  uniqueTitle,
  userDay,
} from "../e2e/todo";

try {
  process.loadEnvFile(".env");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

const BASE_URL = process.env.THEME_BASE_URL;
if (!BASE_URL || new URL(BASE_URL).protocol !== "http:") {
  throw new Error("THEME_BASE_URL (serveur local http) est requise.");
}
credentials(); // échoue tôt si le compte e2e manque

const OUT = path.resolve("qa-screenshots/theme");
const THEMES = ["light", "dark"] as const;
const VIEWPORT = { width: 390, height: 844 };

type Theme = (typeof THEMES)[number];

const shoppingItems = [uniqueTitle("Lait"), uniqueTitle("Pain")];
const wishTitle = uniqueTitle("Casque");
const goalTitle = uniqueTitle("Aurores boréales");

function newContext(browser: Browser, theme: Theme, storageState?: string) {
  return browser
    .newContext({
      baseURL: BASE_URL,
      viewport: VIEWPORT,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: "fr-FR",
      storageState: storageState ?? { cookies: [], origins: [] },
    })
    .then(async (context) => {
      await context.addCookies([
        { name: "NEXT_THEME", value: theme, url: BASE_URL },
      ]);
      return context;
    });
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  // Givre et révélations des tuiles (GSAP) : laissés finir.
  await page.waitForTimeout(1200);
}

async function seed(
  page: Page,
): Promise<{ taskId: string; sharePath: string }> {
  await signIn(page);
  await page.goto("/dashboard");
  const today = await quickAddTask(page, uniqueTitle("Appeler le notaire"), {
    date: userDay(0),
  });
  await quickAddTask(page, uniqueTitle("Relire le devis"), {
    date: userDay(-2),
  });
  await quickAddTask(page, uniqueTitle("Réserver le train"), {
    date: userDay(3),
  });
  await setTaskPriority(page, today, "1");

  await page.goto("/lists/shopping");
  await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
  for (const label of shoppingItems) {
    const launcher = page.getByRole("button", {
      name: fr.shopping.quickAdd.open,
      exact: true,
    });
    const field = page.getByRole("textbox", {
      name: fr.shopping.quickAdd.label,
    });
    await expect(launcher.or(field)).toBeVisible();
    if (await launcher.isVisible()) await launcher.click();
    await field.click();
    await page.keyboard.type(label);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).toBeVisible();
  }
  // Une ligne cochée, pour voir l'état barré.
  await page
    .getByRole("checkbox", { name: shoppingItems[1], exact: true })
    .click();

  await page
    .getByRole("button", { name: fr.shopping.share.trigger, exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: fr.shopping.share.title });
  await expect(dialog.getByText(fr.shopping.share.loading)).toHaveCount(0);
  await dialog
    .getByRole("button", { name: fr.shopping.share.create, exact: true })
    .click();
  await expect(dialog.getByText(/\/l\//).first()).toBeVisible();
  const text = await dialog.getByText(/\/l\//).first().textContent();
  const sharePath = new URL((text ?? "").trim()).pathname;
  await page.keyboard.press("Escape");

  await page.goto("/lists/wishlist");
  await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
  const wish = page.locator("form[data-wishlist-form='add']");
  await wish.getByLabel(fr.wishlist.form.titleLabel).fill(wishTitle);
  await wish.getByLabel(fr.wishlist.form.priceLabel).fill("19,90");
  await wish.getByText(fr.wishlist.priorities.high, { exact: true }).click();
  await wish
    .getByLabel(fr.wishlist.form.categoryLabel)
    .selectOption({ label: fr.categories.base.wishlist.tech });
  await wish.getByRole("button", { name: fr.wishlist.form.submit }).click();
  await expect(
    page.getByRole("checkbox", { name: wishTitle, exact: true }),
  ).toBeVisible();

  await page.goto("/lists/bucket");
  const goal = page.locator("form[data-bucket-form='add']");
  await goal.getByLabel(fr.bucket.form.titleLabel).fill(goalTitle);
  await goal.getByRole("button", { name: fr.bucket.form.submit }).click();
  await expect(
    page.getByRole("checkbox", { name: goalTitle, exact: true }),
  ).toBeVisible();
  return { taskId: today, sharePath };
}

async function removeRows(
  page: Page,
  rows: ReturnType<Page["getByRole"]>,
  trigger: string,
  remove: string,
  dialog?: { title: string; confirm: string },
) {
  while ((await rows.count()) > 0) {
    const before = await rows.count();
    await page.getByRole("button", { name: trigger }).first().click();
    await page.getByRole("menuitem", { name: remove }).click();
    if (dialog) {
      await page
        .getByRole("dialog", { name: dialog.title })
        .getByRole("button", { name: dialog.confirm })
        .click();
    }
    await expect(rows).toHaveCount(before - 1);
  }
}

async function cleanup(page: Page) {
  try {
    await signIn(page);
    await trashTasks(page, takeQuickAdded());

    await page.goto("/lists/shopping");
    await expect(page.getByTestId("shopping-frost")).toHaveCount(0);
    const share = page.getByRole("button", {
      name: fr.shopping.share.trigger,
      exact: true,
    });
    if ((await share.count()) > 0) {
      await share.click();
      const dialog = page.getByRole("dialog", {
        name: fr.shopping.share.title,
      });
      await expect(dialog.getByText(fr.shopping.share.loading)).toHaveCount(0);
      const revoke = dialog.getByRole("button", {
        name: fr.shopping.share.revoke,
        exact: true,
      });
      if ((await revoke.count()) > 0) {
        await revoke.click();
        const confirm = page.getByRole("dialog", {
          name: fr.shopping.share.revokeTitle,
        });
        await confirm
          .getByRole("button", { name: fr.shopping.share.revoke, exact: true })
          .click();
        await expect(confirm).toHaveCount(0);
      }
      await page.keyboard.press("Escape");
    }
    for (const label of shoppingItems) {
      await removeRows(
        page,
        page.getByRole("checkbox", { name: label, exact: true }),
        fr.shopping.itemMenu.trigger.replace("{label}", label),
        fr.shopping.itemMenu.remove,
      );
    }
    await expect(page.getByTestId("removed-toast")).toBeHidden({
      timeout: 10_000,
    });

    await page.goto("/lists/wishlist");
    await expect(page.getByTestId("wishlist-frost")).toHaveCount(0);
    await removeRows(
      page,
      page.getByRole("checkbox", { name: wishTitle, exact: true }),
      fr.wishlist.itemMenu.trigger.replace("{title}", wishTitle),
      fr.wishlist.itemMenu.remove,
      fr.wishlist.remove,
    );

    await page.goto("/lists/bucket");
    await removeRows(
      page,
      page.getByRole("checkbox", { name: goalTitle, exact: true }),
      fr.bucket.itemMenu.trigger.replace("{title}", goalTitle),
      fr.bucket.itemMenu.remove,
      fr.bucket.remove,
    );
  } catch (error) {
    console.error(
      "Nettoyage incomplet : vider le compte e2e à la main.",
      (error as Error).message.split("\n")[0],
    );
    process.exitCode = 1;
  }
}

const browser = await chromium.launch();
let seeded: { taskId: string; sharePath: string } | undefined;
const authDir = mkdtempSync(path.join(os.tmpdir(), "theme-shots-"));
const auth = path.join(authDir, "theme-shots-auth.json");

// Message d'erreur réduit à sa première ligne : le chemin d'un lien de partage est un jeton.
const firstLine = (e: unknown) =>
  (e instanceof Error ? e.message : String(e))
    .split("\n")[0]
    .replace(/\/l\/\S+/g, "/l/[masqué]");
async function gotoShare(page: Page, sharePath: string) {
  try {
    await page.goto(sharePath);
  } catch (e) {
    throw new Error(`Page de partage inaccessible : ${firstLine(e)}`);
  }
}
const setup = await newContext(browser, "light");
const setupPage = await setup.newPage();
try {
  seeded = await seed(setupPage);
  await setup.storageState({ path: auth });

  for (const theme of THEMES) {
    const dir = path.join(OUT, theme);
    mkdirSync(dir, { recursive: true });
    const shot = async (page: Page, name: string, fullPage = true) => {
      await settle(page);
      await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage });
    };

    // Sans session.
    const anon = await newContext(browser, theme);
    const anonPage = await anon.newPage();
    await anonPage.goto("/login");
    await shot(anonPage, "login");
    await gotoShare(anonPage, seeded.sharePath);
    await shot(anonPage, "partage-invite");
    await anon.close();

    // Connecté.
    const context = await newContext(browser, theme, auth);
    const page = await context.newPage();
    await page.goto("/dashboard");
    await shot(page, "dashboard");

    await setBoardPreferences(page, { view: "list" });
    await page.goto("/tasks");
    await shot(page, "taches-liste");

    await setBoardPreferences(page, { view: "board" });
    await page.goto("/tasks");
    await shot(page, "taches-tableau", false);

    await page.goto(`/tasks/${seeded.taskId}`);
    await expect(detailDialog(page)).toBeVisible();
    await shot(page, "tache-detail", false);

    await page.goto("/dashboard");
    const dialog = await openQuickAdd(page);
    await expect(dialog).toBeVisible();
    await shot(page, "ajout-rapide", false);
    await page.keyboard.press("Escape");

    for (const [route, name] of [
      ["/lists/shopping", "courses"],
      ["/lists/wishlist", "wishlist"],
      ["/lists/bucket", "bucket"],
      ["/settings", "reglages"],
    ] as const) {
      await page.goto(route);
      await shot(page, name);
    }

    // Barre d'onglets seule, avec le bouton « + » (viewport, pas de page entière).
    await page.goto("/dashboard");
    await shot(page, "barre-onglets", false);
    await context.close();
  }
} finally {
  rmSync(authDir, { recursive: true, force: true });
  await cleanup(setupPage);
  await setup.close();
  await browser.close();
}
console.log(`Captures dans ${path.relative(process.cwd(), OUT)}/{light,dark}`);
