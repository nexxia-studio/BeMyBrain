import { test as setup } from "@playwright/test";

import { authStatePath } from "./auth-state";
import { signIn } from "./session";

// Une connexion par projet (desktop, mobile) au lieu d'une par test : Neon Auth limite le débit des connexions
// (429) et chaque connexion coûte plusieurs secondes. Le fichier d'état ne garde que les cookies d'auth.
setup.use({ locale: "fr-FR" });

setup("connexion du compte e2e", async ({ page, context }, testInfo) => {
  const project = testInfo.project.name.replace(/^setup-/, "");
  if (project !== "desktop" && project !== "mobile") {
    throw new Error(`Projet de connexion inconnu : ${project}`);
  }
  await signIn(page);

  const state = await context.storageState();
  // Seulement la session : les autres cookies (hauteurs de tuiles, préférences) fausseraient des parcours qui
  // partent d'un navigateur neuf.
  const authOnly = {
    cookies: state.cookies.filter((cookie) =>
      cookie.name.includes("neon-auth"),
    ),
    origins: [],
  };
  if (authOnly.cookies.length === 0) {
    throw new Error("Aucun cookie de session après la connexion.");
  }
  const { mkdir, writeFile } = await import("node:fs/promises");
  const file = authStatePath(project);
  await mkdir(file.replace(/[^/\\]+$/, ""), { recursive: true });
  await writeFile(file, JSON.stringify(authOnly), { mode: 0o600 });
});
