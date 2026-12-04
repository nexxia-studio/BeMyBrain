import { defineConfig, devices } from "@playwright/test";

import { authStatePath } from "./e2e/auth-state";
import {
  assertE2eTargetAllowed,
  shouldStartDevServer,
} from "./scripts/e2e-target.mjs";

// Identifiants du compte e2e (E2E_USER_EMAIL, E2E_USER_PASSWORD) : .env en local, absent en CI.
try {
  process.loadEnvFile(".env");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

// Local par défaut ; E2E_BASE_URL vise une preview HTTPS (sans serveur local).
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const isLocal = new URL(baseURL).protocol === "http:";
// Jamais contre la production : chargement refusé si l'hôte est listé dans E2E_FORBIDDEN_HOSTS.
// raccourci: l'URL *.vercel.app de production n'est pas distinguable d'une preview sans le nom du projet —
// la lister dans E2E_FORBIDDEN_HOSTS à la création du projet Vercel (tâche 17).
assertE2eTargetAllowed(baseURL, process.env.E2E_FORBIDDEN_HOSTS);

// Parcours qui modifient le compte e2e partagé (sa langue) : réglages, palette de commandes, to-do en anglais.
const ACCOUNT_LOCALE_SPEC =
  /(changer-de-langue|palette|todo-langue|listes-langue)\.spec\.ts$/;

const SETUP_SPEC = /auth\.setup\.ts$/;
// Parcours qui testent la connexion, la déconnexion ou l'écran de connexion : navigateur sans session
// (`test.use({ storageState })` en tête de chaque fichier), ils font leur propre connexion.

export default defineConfig({
  testDir: "./e2e",
  // Un seul worker : Neon Auth limite le débit des connexions (429) sur le compte e2e partagé (docs/gotchas.md).
  // BRAIN-75 : desktop et mobile se connectent une fois (projets `setup-*`, `storageState` dans E2E_AUTH_DIR,
  // `.auth` par défaut) au lieu d'une fois par test. Coût évité : une connexion complète (plusieurs secondes) par
  // test connecté, à confirmer par la durée du job e2e en CI. Le projet `langue` ne s'en sert pas : ses parcours
  // changent la langue ou se déconnectent (ce qui révoque la session) et font leur propre connexion ; il tourne
  // aussi en `--no-deps` en CI, sans projet de connexion.
  workers: 1,
  forbidOnly: !!process.env.CI,
  // CI : runner à 2 cœurs, serveur de production et Neon distant ; mesuré le 2026-11-30, les tests passent de 6 à 63 s
  // (journal des durées de la CI) et échouaient sur les 5 s d'attente et les 30 s par test par défaut.
  timeout: process.env.CI ? 60_000 : 30_000,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    // Aucune trace publiée : tous les projets se connectent, et une trace enregistre les champs remplis (mot de
    // passe compris) ; Playwright ne sait pas les masquer. Seule la CI pose E2E_TRACE_SUMMARY : la trace reste
    // sur le runner, `scripts/ci/e2e-trace-net.mjs` n'en imprime que le résumé réseau (jamais envoyée en artefact).
    trace: process.env.E2E_TRACE_SUMMARY ? "retain-on-failure" : "off",
  },
  projects: [
    {
      name: "setup-desktop",
      use: { ...devices["Desktop Chrome"] },
      testMatch: SETUP_SPEC,
    },
    {
      name: "setup-mobile",
      use: {
        ...devices["iPhone 15"],
        browserName: isLocal ? "chromium" : "webkit",
      },
      testMatch: SETUP_SPEC,
    },
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        storageState: authStatePath("desktop"),
      },
      dependencies: ["setup-desktop"],
      // Scénarios propres au mobile (spec) : tag @mobile, exclus ici.
      grepInvert: /@mobile/,
      testIgnore: [ACCOUNT_LOCALE_SPEC, SETUP_SPEC],
    },
    // Scénarios sans variante mobile (spec) : tag @desktop, exclus ici.
    // WebKit refuse les cookies __Secure- de Neon Auth sur http://localhost (plan socle, « e2e avec
    // connexion ») : en local, Chromium avec l'émulation iPhone ; WebKit contre une preview HTTPS.
    {
      name: "mobile",
      use: {
        ...devices["iPhone 15"],
        browserName: isLocal ? "chromium" : "webkit",
        storageState: authStatePath("mobile"),
      },
      dependencies: ["setup-mobile"],
      grepInvert: /@desktop/,
      testIgnore: [ACCOUNT_LOCALE_SPEC, SETUP_SPEC],
    },
    // Changer de langue met le compte e2e partagé en anglais : ce parcours tourne seul, après tous les
    // autres (dependencies), une fois (ses deux largeurs sont fixées dans le fichier), en série.
    {
      name: "langue",
      use: { ...devices["Desktop Chrome"] },
      testMatch: ACCOUNT_LOCALE_SPEC,
      dependencies: ["desktop", "mobile"],
      fullyParallel: false,
    },
  ],
  // Serveur de dev lancé seulement sans E2E_BASE_URL (serveur de la CI ou déjà lancé : jamais de `pnpm dev`).
  webServer:
    isLocal && shouldStartDevServer(process.env.E2E_BASE_URL)
      ? {
          command: "pnpm dev",
          url: baseURL,
          reuseExistingServer: !process.env.CI,
        }
      : undefined,
});
