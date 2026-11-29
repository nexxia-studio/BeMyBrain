import { Pool, type PoolClient } from "@neondatabase/serverless";

import { errorTag } from "./error-tag";

// Fabrique unique des pools de test. Comme `createPool` (src/db/pool.ts) : écouteur d'erreur sur le pool ET
// sur chaque connexion (pg-pool retire le sien pendant une transaction : sans écouteur permanent, un socket
// coupé tue le processus de test avec l'erreur brute, client, hôte et mot de passe compris).

/** Erreur d'une requête de fixture : étiquette seulement (SQLSTATE ou classe), jamais l'erreur du pilote. */
export class TaggedDbError extends Error {
  readonly code: string;
  constructor(tag: string) {
    super(`Erreur de base (${tag})`);
    this.name = "TaggedDbError";
    this.code = tag;
  }
}

export type TestPoolOptions = {
  max?: number;
  /** Remplace toute erreur de `pool.query` par une `TaggedDbError` (pools propriétaire des fixtures). */
  tagErrors?: boolean;
};

export function createTestPool(
  connectionString: string,
  { max, tagErrors = false }: TestPoolOptions = {},
): Pool {
  const pool = new Pool({ connectionString, max });
  const log = () => {
    console.error("Erreur sur une connexion du pool de test.");
  };
  pool.on("error", log);
  pool.on("connect", (client: PoolClient) => {
    client.on("error", log);
  });
  if (tagErrors) tagQueryErrors(pool);
  return pool;
}

/**
 * Enveloppe `pool.query` : une erreur brute du pilote devient une `TaggedDbError`. N'enveloppe QUE `pool.query` :
 * le `client.query` d'un client obtenu par `connect()` (transactions) reste brut, à envelopper par l'appelant.
 */
export function tagQueryErrors(pool: Pool): Pool {
  const raw = pool.query.bind(pool) as (...args: unknown[]) => Promise<unknown>;
  (pool as unknown as { query: unknown }).query = async (
    ...args: unknown[]
  ) => {
    try {
      return await raw(...args);
    } catch (error) {
      throw new TaggedDbError(errorTag(error));
    }
  };
  return pool;
}
