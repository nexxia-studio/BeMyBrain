import { createHash } from "node:crypto";

// Jeton d'un lien de partage : 32 octets en base64url, soit 43 caractères (src/modules/shopping/share.ts).
// La forme est vérifiée avant tout appel à la base : un jeton mal formé ne coûte aucune requête.
const TOKEN_FORM = /^[A-Za-z0-9_-]{43}$/;

export function isGuestTokenForm(token: unknown): token is string {
  return typeof token === "string" && TOKEN_FORM.test(token);
}

/** sha256 hex du jeton : seul ce hachage part vers la base (src/db/guest-db.ts ne voit jamais le jeton clair). */
export function hashGuestToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
