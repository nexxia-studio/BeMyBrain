import { Pool, type PoolClient } from "@neondatabase/serverless";

// Connexion du rôle app_guest (drizzle/0013) aux tests de base. L'URL, mot de passe compris, vient de
// DATABASE_TEST_GUEST_URL (variable d'environnement, jamais en clair dans le dépôt) : en local elle n'existe
// pas tant que la CI (tâche 22) ne la pose pas, les tests qui l'exigent sont alors rouges.

/** Pool d'app_guest. Écouteur d'erreur permanent sur chaque connexion (gotcha pg-pool, `createPool`). */
export function createGuestPool(guestUrl: string): Pool {
  const pool = new Pool({ connectionString: guestUrl, max: 2 });
  pool.on("error", () => {});
  pool.on("connect", (client: PoolClient) => client.on("error", () => {}));
  return pool;
}
