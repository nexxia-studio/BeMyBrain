// Mot de passe d'app_guest (BRAIN-9, PR B) : socle commun du workflow de production
// (guest-password-production.mjs) et du script de dev (scripts/dev-guest-password.mjs).
// ALTER ROLE app_guest WITH LOGIN PASSWORD '<hexadécimal>' en SQL sur HTTP de Neon (TLS), avec l'URL propriétaire.
// Un verrou SCRAM déjà haché a été essayé sur dev (2026-11-29) : Neon le refuse (HTTP 400, « Neon only
// supports being given plaintext passwords »), le mot de passe part donc en clair, par TLS, vers le plan de
// contrôle de Neon, qui le hache lui-même ; comme pour les previews (neon-branch.mjs).
// Sans dépendance (Node 24 : crypto et fetch globaux). Le mot de passe est hexadécimal vérifié par regex :
// ALTER ROLE n'a pas de paramètre, le littéral ne doit rien contenir d'autre.
// Messages : jamais d'hôte, d'URL, de mot de passe ni de corps de réponse.
import { randomBytes } from "node:crypto";

export const GUEST_ROLE = "app_guest";
const HEX = /^[0-9a-f]{32,}$/;

/** Mot de passe aléatoire : 48 caractères hexadécimaux (192 bits). */
export function randomGuestPassword() {
  return randomBytes(24).toString("hex");
}

/**
 * @param {{ fetch: typeof fetch }} io @param {string} ownerUrl @param {string} password
 */
export async function setGuestRolePassword(io, ownerUrl, password) {
  if (!HEX.test(password)) throw new Error("Mot de passe généré refusé.");
  let response;
  try {
    response = await io.fetch(`https://${new URL(ownerUrl).host}/sql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Neon-Connection-String": ownerUrl,
      },
      body: JSON.stringify({
        query: `ALTER ROLE ${GUEST_ROLE} WITH LOGIN PASSWORD '${password}'`,
        params: [],
      }),
    });
  } catch {
    // Erreur d'origine jamais citée (cause réseau, hôte).
    throw new Error(`Pose du mot de passe d'${GUEST_ROLE} : pas de réponse.`);
  }
  // Corps jamais affiché : il peut citer un hôte.
  if (!response.ok) {
    throw new Error(
      `Pose du mot de passe d'${GUEST_ROLE} en échec (HTTP ${response.status}) : migration 0013 appliquée ?`,
    );
  }
}
