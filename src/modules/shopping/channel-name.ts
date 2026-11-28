import { getVercelEnv } from "@/env";
import { uuidSchema } from "@/modules/core/schemas";

import { ShoppingError } from "./errors";

// Canal temps réel d'une liste (ADR-011) : `<préfixe d'environnement>shopping:<channel_id>`. Le préfixe est
// dérivé ICI, côté serveur, de VERCEL_ENV (production → `prod:`, preview → `preview:`, tout le reste, dont
// l'absence → `dev:`) : jamais d'un paramètre ni du client. Les deux applications Ably sont cloisonnées par
// clé (production : `prod:*` ; previews et local : `preview:*` et `dev:*`) ; le préfixe sépare en plus preview
// et local. Publication et jeton d'abonnement passent tous deux par cette fonction.

function channelPrefix(): string {
  const env = getVercelEnv();
  if (env === "production") return "prod:";
  if (env === "preview") return "preview:";
  return "dev:";
}

/** Nom complet du canal d'une liste. `channelId` : uuid (colonne `channel_id`), sinon `invalid_params`. */
export function channelName(channelId: string): string {
  const parsed = uuidSchema.safeParse(channelId);
  if (!parsed.success) throw new ShoppingError("invalid_params");
  return `${channelPrefix()}shopping:${parsed.data.toLowerCase()}`;
}
