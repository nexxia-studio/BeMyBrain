import { z } from "zod";

// Imports relatifs : ce fichier est aussi chargé par drizzle.config.ts, hors alias tsconfig.
import { parseEnv, type EnvSource } from "./db/parse-env";
import {
  assertAppNotOnProduction,
  assertSameHost,
} from "./db/production-guard";

const httpsUrl = () => z.url({ protocol: /^https$/ });

// Variables lues par l'app au runtime. L'URL propriétaire (DATABASE_URL) n'y figure pas :
// l'app ne parle à la base qu'avec le rôle restreint app_backend (ADR-002).
// Les variables des migrations vivent dans src/db/migration-env.ts.
const appEnvSchema = z.object({
  DATABASE_AUTHENTICATED_URL: z.url(),
  NEON_AUTH_BASE_URL: httpsUrl(),
  NEON_AUTH_JWKS_URL: httpsUrl(),
  // iss et aud exacts des jetons Neon Auth de la branche : l'origine de NEON_AUTH_BASE_URL
  // (doc Neon « JWT », vérifiée le 2026-11-12). Vérifiés par withUserDb.
  NEON_AUTH_ISSUER: httpsUrl(),
  NEON_AUTH_AUDIENCE: httpsUrl(),
});

export type AppEnv = z.infer<typeof appEnvSchema>;

export function parseAppEnv(source: EnvSource): AppEnv {
  // L'URL propriétaire n'existe jamais au runtime Vercel (ADR-010).
  if (source.VERCEL === "1" && source.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL est définie au runtime Vercel : retirer cette variable du projet Vercel (ADR-010).",
    );
  }
  const env = parseEnv(appEnvSchema, source);
  // Neon Auth pose iss = aud = origine exacte de l'URL Neon Auth : toute autre valeur refuserait
  // tous les jetons, ou accepterait ceux d'une autre branche. Message : noms de variables seulement.
  const authOrigin = new URL(env.NEON_AUTH_BASE_URL).origin;
  for (const name of ["NEON_AUTH_ISSUER", "NEON_AUTH_AUDIENCE"] as const) {
    if (env[name] !== authOrigin) {
      throw new Error(
        `${name} doit valoir exactement l'origine de NEON_AUTH_BASE_URL (schéma et hôte seulement, sans chemin ni barre finale). Voir .env.example.`,
      );
    }
  }
  // Si l'URL propriétaire est aussi définie (local), elle doit viser la même branche.
  assertSameHost(source, "DATABASE_URL", "DATABASE_AUTHENTICATED_URL");
  // Hors production et hors Vercel, jamais la branche production.
  assertAppNotOnProduction(source);
  return env;
}

let appEnv: AppEnv | undefined;

/** Variables de l'app, validées au premier accès. */
export function getAppEnv(): AppEnv {
  appEnv ??= parseAppEnv(process.env);
  return appEnv;
}

// Rôle app_guest (page invitée, BRAIN-9) : hors du schéma de l'app exprès. Absente ou invalide, seul l'accès
// invité est indisponible (src/db/guest-db.ts) ; l'app, elle, démarre. Valeur jamais citée dans une erreur.
const guestEnvSchema = z.object({
  DATABASE_GUEST_URL: z.url().optional().catch(undefined),
});

/**
 * URL du rôle app_guest, lue à chaque appel (jamais à l'import) ; undefined si absente, vide, invalide ou refusée
 * par les garde-fous d'hôte de l'app (production en local, autre branche que DATABASE_AUTHENTICATED_URL).
 * Le refus reste « indisponible » : l'app tourne sans la variable, aucune valeur ni hôte n'est cité.
 */
export function getGuestDatabaseUrl(): string | undefined {
  const raw = process.env.DATABASE_GUEST_URL;
  const url = guestEnvSchema.parse({
    DATABASE_GUEST_URL: raw || undefined,
  }).DATABASE_GUEST_URL;
  if (!url) return undefined;
  // Le rôle de l'invité est app_guest, et lui seul (drizzle/0013) : toute autre identité est refusée.
  try {
    if (decodeURIComponent(new URL(url).username) !== "app_guest")
      return undefined;
  } catch {
    return undefined;
  }
  try {
    // Mêmes règles que DATABASE_AUTHENTICATED_URL (parseAppEnv) ; les messages d'erreur sont écartés.
    assertAppNotOnProduction({
      NODE_ENV: process.env.NODE_ENV,
      VERCEL: process.env.VERCEL,
      NEON_PRODUCTION_HOST: process.env.NEON_PRODUCTION_HOST,
      DATABASE_AUTHENTICATED_URL: url,
    });
    assertSameHost(
      {
        DATABASE_GUEST_URL: url,
        DATABASE_AUTHENTICATED_URL: process.env.DATABASE_AUTHENTICATED_URL,
      },
      "DATABASE_GUEST_URL",
      "DATABASE_AUTHENTICATED_URL",
    );
  } catch {
    return undefined;
  }
  return url;
}

/**
 * Clé de chiffrement des jetons de partage (base64, 32 octets), lue à chaque appel, jamais à l'import ; undefined si
 * absente ou vide. N'échoue jamais au démarrage ; la validité (longueur) est jugée par le module de chiffrement des listes.
 */
export function getShareTokenKey(): string | undefined {
  return process.env.SHARE_TOKEN_KEY || undefined;
}

/**
 * Clé d'API Ably du serveur (`appId.keyId:secret`), lue à chaque appel, jamais à l'import ; undefined si absente
 * ou vide. Optionnelle : sans elle, aucune publication temps réel et aucun jeton (rattrapage par relecture
 * seulement). Valeur jamais citée dans une erreur, un journal ni un résultat.
 */
export function getAblyApiKey(): string | undefined {
  return process.env.ABLY_API_KEY || undefined;
}

/** Environnement Vercel (`production`, `preview`, `development`), lu à chaque appel ; undefined hors Vercel. */
export function getVercelEnv(): string | undefined {
  return process.env.VERCEL_ENV || undefined;
}

// Variables du SDK Neon Auth (connexion, session, proxy). Sans connexion à la base :
// l'écran de connexion et le proxy n'en ont pas besoin.
const authEnvSchema = z.object({
  NEON_AUTH_BASE_URL: httpsUrl(),
  // Signe le cookie de cache de session (HMAC-SHA256) ; le SDK exige 32 caractères minimum.
  NEON_AUTH_COOKIE_SECRET: z.string().min(32),
});

export type AuthEnv = z.infer<typeof authEnvSchema>;

export function parseAuthEnv(source: EnvSource): AuthEnv {
  return parseEnv(authEnvSchema, source);
}

let authEnv: AuthEnv | undefined;

/** Variables de l'auth, validées au premier accès. */
export function getAuthEnv(): AuthEnv {
  authEnv ??= parseAuthEnv(process.env);
  return authEnv;
}
