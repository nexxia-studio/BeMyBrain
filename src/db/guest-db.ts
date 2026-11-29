// Défense en plus : accès base, jamais dans un bundle client.
import "server-only";

import { getGuestDatabaseUrl } from "@/env";

import { sqlStateOf } from "./database-error";
import { createPool, type AppPool } from "./pool";

// Seul point du code qui lit DATABASE_GUEST_URL (rôle app_guest, drizzle/0013). Interne à la page invitée
// (src/app/l/**, garde eslint). N'appelle que les fonctions guest.* : aucune table, aucun SQL libre exporté.
// Le jeton arrive déjà haché (sha256 hex) : ce fichier ne voit jamais le jeton clair.

/** Nature d'un échec, sans valeur : la page invitée choisit son message d'après `kind` seul. */
export type GuestDbErrorKind =
  | "invalid-link" // GL001 : lien inconnu, révoqué ou mal formé
  | "label-too-long" // GL002
  | "list-full" // GL003
  | "rate-limited" // GL004
  | "invalid-input" // GL005
  | "item-not-found" // GL006
  | "isolation" // GL007
  | "busy" // 55P03 : lock_timeout, « réessaie »
  | "unavailable"; // variable absente ou invalide, base injoignable, toute autre erreur

const KIND_BY_SQLSTATE: Record<string, GuestDbErrorKind> = {
  GL001: "invalid-link",
  GL002: "label-too-long",
  GL003: "list-full",
  GL004: "rate-limited",
  GL005: "invalid-input",
  GL006: "item-not-found",
  GL007: "isolation",
  "55P03": "busy",
};

/** Erreur de l'accès invité. Message fixe, sans cause chaînée : ni URL, ni hôte, ni erreur du pilote. */
export class GuestDbError extends Error {
  readonly kind: GuestDbErrorKind;
  /** SQLSTATE (5 caractères, sans secret) pour le journal ; jamais dans message, cause ni JSON. */
  readonly sqlState?: string;
  constructor(kind: GuestDbErrorKind, sqlState?: string) {
    super(`Accès invité : ${kind}`);
    this.name = "GuestDbError";
    this.kind = kind;
    if (sqlState) {
      // Non énumérable : absent de JSON.stringify.
      Object.defineProperty(this, "sqlState", {
        value: sqlState,
        enumerable: false,
      });
    }
  }
}

export type GuestListItem = {
  id: string;
  label: string;
  aisle_key: string;
  checked_at: string | null;
  added_by_guest: boolean;
};
export type GuestList = {
  name: string;
  rev: number;
  channel_id: string;
  aisle_order: string[] | null;
  items: GuestListItem[];
};
export type GuestOverride = { keyword: string; aisle_key: string };

// Pool ouvert à la première utilisation : importer ce module ne lit aucune variable et n'ouvre rien.
// Sans DATABASE_GUEST_URL, seule l'utilisation échoue (« unavailable »), le reste de l'app tourne.
let pool: AppPool | undefined;

function getPool(): AppPool {
  if (pool) return pool;
  const url = getGuestDatabaseUrl();
  if (!url) throw new GuestDbError("unavailable");
  pool = createPool(url, "app_guest");
  return pool;
}

async function call<T>(text: string, params: unknown[]): Promise<T> {
  try {
    // Une seule instruction, READ COMMITTED par défaut (exigé par GL007).
    const result = await getPool().query(text, params);
    const row = result.rows[0] as { result: T } | undefined;
    if (!row || row.result === null || row.result === undefined)
      throw new GuestDbError("unavailable");
    return row.result;
  } catch (error) {
    if (error instanceof GuestDbError) throw error;
    const code = sqlStateOf(error);
    throw new GuestDbError(
      (code && KIND_BY_SQLSTATE[code]) || "unavailable",
      code,
    );
  }
}

export function guestReadList(tokenHash: string): Promise<GuestList> {
  return call("SELECT guest.read_list($1) AS result", [tokenHash]);
}

/** Corrections de rayon du créateur du lien : lues côté serveur seulement, jamais renvoyées au navigateur. */
export function guestReadOverrides(
  tokenHash: string,
): Promise<GuestOverride[]> {
  return call("SELECT guest.read_overrides($1) AS result", [tokenHash]);
}

export function guestAddItem(
  tokenHash: string,
  label: string,
  aisleKey: string,
): Promise<{ id: string; label: string; aisle_key: string; rev: number }> {
  return call("SELECT guest.add_item($1, $2, $3) AS result", [
    tokenHash,
    label,
    aisleKey,
  ]);
}

export function guestSetChecked(
  tokenHash: string,
  itemId: string,
  checked: boolean,
): Promise<{ rev: number }> {
  return call("SELECT guest.set_checked($1, $2, $3) AS result", [
    tokenHash,
    itemId,
    checked,
  ]);
}
