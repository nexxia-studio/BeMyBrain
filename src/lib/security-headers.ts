// En-têtes de sécurité HTTP (audit de la tâche 10 du socle).
// La CSP porte un nonce par requête, posé par src/proxy.ts : l'App Router injecte des scripts en ligne
// (données RSC) qu'une CSP sans nonce bloque, sauf à autoriser 'unsafe-inline'. Doc locale de Next 16 :
// node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md.
// Les autres en-têtes, sans nonce, sont posés sur toutes les routes par next.config.ts.

type CspOptions = {
  nonce: string;
  isDevelopment: boolean;
  /** Origine https du point d'ingestion Sentry (dérivée de SENTRY_DSN par src/proxy.ts), ou rien. */
  sentryOrigin?: string;
  /** Page invitée `/l/*` : aucune image, même pas `data:` ni `blob:`, jamais `https:` (spec listes, Q7). */
  guestPage?: boolean;
};

/**
 * En-tête de requête interne posé par src/proxy.ts (toujours écrasé, jamais repris du client) : copie du
 * nonce de la CSP. readCspNonce ne fait confiance au nonce que s'il est présent et identique.
 */
export const CSP_NONCE_MARKER_HEADER = "x-bmb-csp-nonce";

/**
 * CSP d'une page. Polices `next/font` auto-hébergées ('self'), Neon Auth appelé côté serveur seulement
 * (aucune origine tierce dans connect-src). Seule exception : le point d'ingestion de Sentry, envoyé
 * directement par le navigateur (pas de tunnel : il ouvrirait une route publique de relais chez nous).
 */
export function contentSecurityPolicy({
  nonce,
  isDevelopment,
  sentryOrigin,
  guestPage = false,
}: CspOptions): string {
  const directives: string[][] = [
    ["default-src", "'self'"],
    // En développement, React reconstruit les piles d'erreurs serveur avec eval.
    [
      "script-src",
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(isDevelopment ? ["'unsafe-eval'"] : []),
    ],
    // Balises <style> : nonce en production ; en développement, Turbopack injecte les styles sans nonce.
    [
      "style-src",
      "'self'",
      isDevelopment ? "'unsafe-inline'" : `'nonce-${nonce}'`,
    ],
    // Attributs style="" rendus côté serveur (Motion, Next) : un nonce ne les couvre pas.
    // raccourci: attributs style autorisés — retirer si aucun composant n'en rend plus.
    ["style-src-attr", "'unsafe-inline'"],
    ["img-src", ...(guestPage ? ["'self'"] : ["'self'", "blob:", "data:"])],
    ["font-src", "'self'"],
    ["connect-src", "'self'", ...(sentryOrigin ? [sentryOrigin] : [])],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
    ...(isDevelopment ? [] : [["upgrade-insecure-requests"]]),
  ];
  return directives.map((parts) => parts.join(" ")).join("; ");
}

/** Nonce de 128 bits aléatoires, en base64, un par requête. */
export function createNonce(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString(
    "base64",
  );
}

/**
 * En-têtes de la page invitée `/l/*` (liste partagée par lien, sans compte) : hors index, aucun référent
 * (l'URL porte le jeton), jamais en cache. Posés par src/proxy.ts (toutes les réponses de la route, 404 et
 * Server Actions comprises) et par next.config.ts (après les en-têtes communs : la dernière règle l'emporte).
 */
export const GUEST_PAGE_HEADERS: { key: string; value: string }[] = [
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cache-Control", value: "no-store" },
];

/** En-têtes sans nonce, posés sur toutes les routes par next.config.ts. */
export function securityHeaders({
  isProduction,
}: {
  isProduction: boolean;
}): { key: string; value: string }[] {
  return [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value:
        "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
    },
    // Deux ans ; jamais en local (HTTP).
    ...(isProduction
      ? [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
        ]
      : []),
  ];
}
