import { expect, type Page } from "@playwright/test";

import fr from "../messages/fr.json";

/**
 * Compte e2e dédié, présent sur la branche Neon `dev` seulement, jamais en production. Les e2e connectés ne
 * tournent pas contre une preview tant qu'elle n'a pas de compte e2e.
 */
export function credentials(): { email: string; password: string } {
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "E2E_USER_EMAIL et E2E_USER_PASSWORD manquantes : compte e2e dédié de la branche dev (voir .env.example).",
    );
  }
  return { email, password };
}

/**
 * Se connecte par l'écran de connexion (interface en français) et attend le tableau de bord. Si le contexte
 * porte déjà une session (storageState du projet), ouvre simplement le tableau de bord ; session refusée ou
 * expirée (renvoi vers /login) : vraie connexion. Un test qui veut le parcours complet vide d'abord les cookies.
 */
export async function signIn(page: Page): Promise<void> {
  const cookies = await page.context().cookies();
  if (cookies.some((cookie) => cookie.name.includes("neon-auth"))) {
    await page.goto("/dashboard");
    if (/\/dashboard$/.test(new URL(page.url()).pathname)) return;
  }
  const { email, password } = credentials();
  await page.goto("/login");
  await page.getByLabel(fr.auth.login.email).fill(email);
  await page.getByLabel(fr.auth.login.password).fill(password);
  await page.getByRole("button", { name: fr.auth.login.submit }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
