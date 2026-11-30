import { expect, test, type Page } from "@playwright/test";

import { signIn } from "./session";

// BRAIN-83 : la barre d'onglets se cache en descendant, revient en remontant, reste là sur une page courte.
// Projet « mobile » seulement (tag @mobile). Page longue : une cale de 4000 px ajoutée au DOM (robuste, ne
// dépend pas du contenu du compte e2e) ; page courte : Réglages.
test.use({ locale: "fr-FR" });

test.beforeEach(async ({ context }) => {
  await context.clearCookies();
});

const bar = (page: Page) => page.locator("[data-tab-bar]");
const barNav = (page: Page) => page.locator("[data-tab-bar] > nav");
const barTranslate = (page: Page) =>
  bar(page).evaluate((el) => getComputedStyle(el).translate);

// Vraie molette : un défilement sans geste (`window.scrollBy`, VoiceOver) ne cache pas la barre.
async function scrollBy(page: Page, y: number) {
  await page.mouse.move(100, 300);
  await page.mouse.wheel(0, y);
  await page.waitForTimeout(400);
}

test("@mobile la barre se cache en descendant et revient près du haut", async ({
  page,
}) => {
  await signIn(page);
  await page.evaluate(() => {
    const spacer = document.createElement("div");
    spacer.style.setProperty("height", "4000px");
    document.body.append(spacer);
  });
  await expect(bar(page)).not.toHaveAttribute("data-hidden", "true");
  expect(await barTranslate(page)).toBe("none");

  await scrollBy(page, 200);
  await expect(bar(page)).toHaveAttribute("data-hidden", "true");
  await expect(bar(page)).toHaveJSProperty("inert", true);
  await expect.poll(() => barTranslate(page)).not.toMatch(/^(none|0px 0px)$/);
  // Fin de la transition (300 ms) : estompée, floue, hors du rendu (ni focus ni lecteur d'écran).
  await expect(barNav(page)).toHaveCSS("opacity", "0");
  await expect(barNav(page)).toHaveCSS("filter", /blur\(6px\)/);
  await expect(bar(page)).toHaveCSS("visibility", "hidden");

  await scrollBy(page, -50);
  await expect(bar(page)).not.toHaveAttribute("data-hidden", "true");
  expect(await barTranslate(page)).toBe("none");
  await expect(bar(page)).toHaveCSS("visibility", "visible");
  await expect(barNav(page)).toHaveCSS("opacity", "1");
  await expect(barNav(page)).toHaveCSS("filter", "none");
});

test("@mobile un défilement sans geste ne cache pas la barre", async ({
  page,
}) => {
  await signIn(page);
  await page.evaluate(() => {
    const spacer = document.createElement("div");
    spacer.style.setProperty("height", "4000px");
    document.body.append(spacer);
  });
  await page.evaluate(() => window.scrollBy(0, 300));
  await page.waitForTimeout(400);
  await expect(bar(page)).not.toHaveAttribute("data-hidden", "true");
});

test("@mobile la barre reste visible sur une page courte", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(bar(page)).toBeVisible();
  // Garantie d'une page courte, quelle que soit la hauteur de Réglages : on retire son contenu.
  await page
    .locator("main")
    .evaluate((el) => el.style.setProperty("display", "none"));
  const scrollable = await page.evaluate(
    () => document.documentElement.scrollHeight > window.innerHeight + 1,
  );
  expect(scrollable).toBe(false);
  await scrollBy(page, 200);
  await expect(bar(page)).not.toHaveAttribute("data-hidden", "true");
});

test.describe("mouvement réduit", () => {
  test.use({ reducedMotion: "reduce" });

  test("@mobile la barre se cache par un simple fondu court, sans glissé ni flou", async ({
    page,
  }) => {
    await signIn(page);
    await page.evaluate(() => {
      const spacer = document.createElement("div");
      spacer.style.setProperty("height", "4000px");
      document.body.append(spacer);
    });
    const props = await barNav(page).evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        duration: style.transitionDuration,
        properties: style.transitionProperty,
      };
    });
    expect(props.duration).toBe("0.12s");
    expect(props.properties).toBe("opacity");

    await scrollBy(page, 200);
    await expect(bar(page)).toHaveAttribute("data-hidden", "true");
    await expect(bar(page)).toHaveJSProperty("inert", true);
    expect(await barTranslate(page)).toBe("none");
    await expect(barNav(page)).toHaveCSS("opacity", "0");
    await expect(barNav(page)).toHaveCSS("filter", "none");
    await expect(bar(page)).toHaveCSS("visibility", "hidden");
  });
});
