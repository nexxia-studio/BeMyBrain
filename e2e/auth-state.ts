import path from "node:path";

/**
 * Dossier du `storageState` des e2e : cookies de session, donc jamais committé (`.gitignore`), jamais journalisé,
 * jamais exporté du runner. En CI il peut vivre sous `$RUNNER_TEMP` via E2E_AUTH_DIR.
 */
export function authStatePath(project: "desktop" | "mobile"): string {
  return path.resolve(process.env.E2E_AUTH_DIR ?? ".auth", `${project}.json`);
}
