import { captureException } from "@sentry/nextjs";

import { GuestDbError, type GuestDbErrorKind } from "@/db/guest-db";

// Issues d'une Server Action invitée : un code fixe, traduit par l'écran (`guest.errors.<code>`). Jamais
// le message de la base, une valeur reçue ni le jeton.
export type GuestActionCode = GuestDbErrorKind;

export type GuestActionResult =
  { ok: true; rev: number } | { ok: false; code: GuestActionCode };

/** Pannes qui méritent Sentry ; un refus attendu (lien révoqué, plafond, saisie) n'est qu'une ligne de journal. */
const REPORTED: ReadonlySet<string> = new Set(["unavailable", "isolation"]);

/**
 * Journal et Sentry : lieu, nature et SQLSTATE seulement. Jamais l'erreur elle-même (le pilote y porte son
 * client, hôte et mot de passe), jamais le jeton, son hachage, un libellé ni un identifiant d'article.
 */
export function reportGuestFailure(error: unknown, where: string): void {
  const kind = error instanceof GuestDbError ? error.kind : "unexpected";
  const sqlState = error instanceof GuestDbError ? error.sqlState : undefined;
  console.error("[guest] échec", { where, kind, sqlState });
  if (kind === "unexpected" || REPORTED.has(kind))
    captureException(new Error(`guest : ${kind} (${where})`), {
      tags: { module: "guest", where },
    });
}

/** Nature d'une erreur de l'accès invité ; tout ce qui n'en est pas une est « unavailable ». */
export function guestCodeOf(error: unknown): GuestActionCode {
  return error instanceof GuestDbError ? error.kind : "unavailable";
}
