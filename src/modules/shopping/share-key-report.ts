import { captureException } from "@sentry/nextjs";

// Clé SHARE_TOKEN_KEY posée mais refusée (longueur, base64, perte ou changement de valeur) : la variable
// existe, le chiffrement échoue. Signalé à Sentry avec un message FIXE : ni valeur de clé, ni jeton, ni id
// (règle sentry.md). Une variable absente n'est pas une panne : rien n'est envoyé.
// Une fois par processus et par raison (drapeau de module) : sinon un événement par ouverture de la feuille.
// L'écran lit `keyRejected` pour proposer « régénérer pour l'afficher ici » : le signal ne dépend pas de Sentry.
export type ShareKeyReason = "encrypt" | "decrypt";

const reported = new Set<ShareKeyReason>();

export function reportShareKeyRejected(reason: ShareKeyReason): void {
  if (reported.has(reason)) return;
  reported.add(reason);
  captureException(new Error("SHARE_TOKEN_KEY refusée"), {
    tags: { module: "shopping", reason },
  });
}

/** Pour les tests : remet les drapeaux à zéro. */
export function resetShareKeyReports(): void {
  reported.clear();
}
