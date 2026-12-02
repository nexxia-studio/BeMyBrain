import { expect, type Page, test } from "@playwright/test";

import fr from "../messages/fr.json";
import { probeRemoteImage } from "./csp";
import { credentials, signIn } from "./session";

// BRAIN-48 : lien direct ouvert sans session → /login?next=<chemin> → connexion → page demandée.
// Parcours de connexion : navigateur sans session, connexion propre (BRAIN-75).
test.use({ storageState: { cookies: [], origins: [] }, locale: "fr-FR" });

const AUTH_COOKIES = /^__Secure-neon-auth\./;

// Pages /lists/* : une seule CSP pour toute la section, `img-src https:` comprise (listes-navigation).
const REMOTE_IMAGE_LIST_PAGES = [
  "/lists/shopping",
  "/lists/wishlist",
  "/lists/bucket",
];

test.beforeEach(async ({ context }) => {
  await context.clearCookies();
});

async function submitLogin(page: Page): Promise<void> {
  const { email, password } = credentials();
  await page.getByLabel(fr.auth.login.email).fill(email);
  await page.getByLabel(fr.auth.login.password).fill(password);
  await page.getByRole("button", { name: fr.auth.login.submit }).click();
}

test("/tasks sans session → /login?next=%2Ftasks → connexion → /tasks", async ({
  page,
}) => {
  await page.goto("/tasks");
  await expect(page).toHaveURL(/\/login\?next=%2Ftasks$/);

  await submitLogin(page);

  await expect(page).toHaveURL(/\/tasks$/);
});

for (const path of REMOTE_IMAGE_LIST_PAGES) {
  test(`${path} sans session → connexion → même page, rechargée, images https admises`, async ({
    page,
  }) => {
    await page.goto(path);
    await expect(page).toHaveURL(
      new RegExp(`/login\\?next=${encodeURIComponent(path)}$`),
    );

    // Le document de la page demandée (pas le RSC) : sa CSP porte l'`img-src` de la page.
    const documentResponse = page.waitForResponse(
      (response) =>
        response.request().resourceType() === "document" &&
        new URL(response.url()).pathname === path,
    );
    await submitLogin(page);
    const response = await documentResponse;

    await expect(page).toHaveURL(new RegExp(`${path}$`));
    expect(response.status()).toBe(200);
    const csp = (await response.headerValue("content-security-policy")) ?? "";
    const imgSrc = csp
      .split(";")
      .map((directive) => directive.trim())
      .find((directive) => directive.startsWith("img-src"));
    expect(imgSrc).toContain("https:");
    // Image https servie par l'interception (aucun accès réseau) : refusée avant toute requête si la CSP la bloque.
    const probe = await probeRemoteImage(page);
    expect(probe.violated).toBe(false);
    expect(probe.loaded).toBe(true);
  });
}

// VÉRIFICATION (spec, BRAIN-48) : session perdue, navigation côté client (requête RSC) vers une autre page.
// Observé (2026-12-02, next start) : la requête RSC vers /tasks reçoit un 307, puis Next retombe sur une navigation
// de document : /tasks en 307, puis /login?next=%2Ftasks en 200. L'URL finale est donc bien celle attendue, mais
// par un rechargement complet, pas par une navigation douce.
test("connecté sur /settings, cookies d'auth retirés, clic vers /tasks → /login?next=%2Ftasks", async ({
  page,
  context,
}) => {
  await signIn(page);
  await page.goto("/settings");
  await context.clearCookies({ name: AUTH_COOKIES });
  const tasksRequests: { rsc: boolean; status: number }[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname !== "/tasks") return;
    tasksRequests.push({
      rsc: response.request().headers()["rsc"] === "1",
      status: response.status(),
    });
  });

  await page.locator('a[href="/tasks"]:visible').first().click();

  await expect(page).toHaveURL(/\/login\?next=%2Ftasks$/);
  expect(tasksRequests.some((r) => r.rsc && r.status === 307)).toBe(true);
});
