import type { NeonDatabase } from "drizzle-orm/neon-serverless";

import { getMigrationEnv } from "./migration-env";
import { DatabaseError, sqlStateOf } from "./database-error";
import { createPool, type AppPool } from "./pool";
import { createPooledDb, runTransaction } from "./transaction-retry";

// Rôle propriétaire : contourne la RLS. Réservé aux scripts (seed) et aux tests.
// Import interdit depuis src/app, src/components et src/modules (eslint.config.mjs).

export type AdminTx = Parameters<Parameters<NeonDatabase["transaction"]>[0]>[0];

const POOL_NAME = "propriétaire" as const;

// Pool ouvert au premier appel : importer ce module ne lit aucune variable et n'ouvre rien.
let pool: AppPool | undefined;

function getPool(): AppPool {
  pool ??= createPool(getMigrationEnv().DATABASE_URL, POOL_NAME);
  return pool;
}

/**
 * Exécute `fn` dans une transaction du rôle propriétaire, par le même mécanisme que withUserDb (BRAIN-50) :
 * connexion prise et rendue par transaction (createPooledDb, une vraie transaction même sous tsx), une seule
 * nouvelle tentative si la connexion tombe avant `fn`, jamais après.
 */
export async function withAdminTx<T>(
  fn: (tx: AdminTx) => Promise<T>,
): Promise<T> {
  const current = getPool();
  // Erreur de fn, mémorisée : si le ROLLBACK échoue ensuite (connexion morte), Drizzle la remplace par celle du
  // ROLLBACK, brute (le pilote y joint son client : hôte, mot de passe). L'erreur d'origine est relancée.
  const failure: { error?: unknown } = {};
  try {
    return await runTransaction(
      {
        db: createPooledDb(current),
        evictIdle: current.evictIdle,
        poolName: POOL_NAME,
      },
      // Aucune identité à poser : le rôle propriétaire ne passe pas par la RLS.
      async () => undefined,
      async (tx) => {
        try {
          return await fn(tx);
        } catch (error) {
          failure.error = error;
          throw error;
        }
      },
    );
  } catch (error) {
    if ("error" in failure) throw failure.error;
    // Échec hors de fn (connexion, BEGIN, COMMIT, ROLLBACK) : message fixe + SQLSTATE, comme withUserDb.
    throw new DatabaseError(sqlStateOf(error));
  }
}

/** Ferme le pool propriétaire (fin du script) ; un appel suivant à withAdminTx en rouvre un. */
export async function endAdminPool(): Promise<void> {
  const current = pool;
  pool = undefined;
  await current?.end();
}
