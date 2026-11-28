import { captureException } from "@sentry/nextjs";

// Clé SHARE_TOKEN_KEY posée mais refusée (longueur, base64, perte ou changement de valeur) : la variable
// existe, le chiffrement échoue. Signalé à Sentry avec un message FIXE : ni valeur de clé, ni jeton, ni id
// (règle sentry.md). Une variable absente n'est pas une panne : rien n'est envoyé.
export function reportShareKeyRejected(): void {
  captureException(new Error("SHARE_TOKEN_KEY refusée"), {
    tags: { module: "shopping" },
  });
}
