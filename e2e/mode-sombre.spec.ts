import { expect, type Page, test } from "@playwright/test";

import fr from "../messages/fr.json";
import { watchCspViolations } from "./csp";
import { signIn } from "./session";

// Mode sombre (BRAIN-77), scénario 2 de la spec : Réglages > Apparence. Le thème est un cookie de l'appareil
// (NEXT_THEME), il ne touche pas au compte : seul ce cookie est retiré en fin de test.
test.use({ locale: "fr-FR" });

const SETTINGS_PATH = "/settings";
const LIGHT_BACKGROUND = "rgb(232, 236, 245)"; // --mist
const DARK_BACKGROUND = "rgb(28, 30, 34)"; // --night

function background(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

async function openAppearance(page: Page) {
  await signIn(page);
  await page.goto(SETTINGS_PATH);
  await expect(
    page.getByRole("heading", { level: 2, name: fr.settings.appearance.title }),
  ).toBeVisible();
}

// Les radios sont masquées (sr-only) : on clique leur étiquette, cible de 44 px.
function choice(page: Page, name: string) {
  return page
    .getByRole("radiogroup", { name: fr.settings.appearance.title })
    .getByText(name, { exact: true });
}

test.afterEach(async ({ context }) => {
  await context.clearCookies({ name: "NEXT_THEME" });
});

test("@smoke Sombre : le fond change à l'instant et reste sombre après rechargement", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);
  await context(page).clearCookies({ name: "NEXT_THEME" });
  await openAppearance(page);
  await choice(page, fr.settings.appearance.light).click();
  await expect.poll(() => background(page)).toBe(LIGHT_BACKGROUND);

  await choice(page, fr.settings.appearance.dark).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => background(page)).toBe(DARK_BACKGROUND);

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => background(page)).toBe(DARK_BACKGROUND);
  await expect(
    page
      .getByRole("radiogroup", { name: fr.settings.appearance.title })
      .getByRole("radio", { name: fr.settings.appearance.dark }),
  ).toBeChecked();
  expect(violations).toEqual([]);
});

test.describe("système sombre", () => {
  test.use({ colorScheme: "dark" });

  test("@smoke Système suit le thème de l'appareil ; Clair le force", async ({
    page,
  }) => {
    await context(page).clearCookies({ name: "NEXT_THEME" });
    await openAppearance(page);
    await expect.poll(() => background(page)).toBe(DARK_BACKGROUND);
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");

    await choice(page, fr.settings.appearance.light).click();
    await expect.poll(() => background(page)).toBe(LIGHT_BACKGROUND);
    await page.reload();
    await expect.poll(() => background(page)).toBe(LIGHT_BACKGROUND);

    await choice(page, fr.settings.appearance.system).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
    await expect.poll(() => background(page)).toBe(DARK_BACKGROUND);
  });
});

function context(page: Page) {
  return page.context();
}
