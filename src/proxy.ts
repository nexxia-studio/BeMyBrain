import { NextRequest, NextResponse } from "next/server";

import { appOrigin, returnPath } from "@/lib/auth/return-path";
import {
  GUEST_LIST_PATH,
  HOME_PATH,
  LOGIN_PATH,
  PUBLIC_ROUTES,
} from "@/lib/auth/routes";
import { getAuth } from "@/lib/auth/server";
import { CSP_SECTION_HEADER, cspSection } from "@/lib/csp-section";
import {
  contentSecurityPolicy,
  createNonce,
  CSP_NONCE_MARKER_HEADER,
  GUEST_PAGE_HEADERS,
} from "@/lib/security-headers";
import { sentryDsnOrigin } from "@/lib/sentry-options";

// Convention Next 16 : proxy.ts remplace middleware.ts (runtime Node.js).
// Toute page sans session valide est redirigée vers /login, sauf les routes publiques.
// Garde optimiste : le layout de (app) revérifie la session côté serveur.
// Pose aussi la CSP à nonce de chaque page (doc Next « Content Security Policy ») : toutes les pages
// sont rendues à la demande (cookies lus partout), Next applique le nonce lu dans l'en-tête de requête.

// Dernier segment avec extension (`/x.png`, `/robots.txt`) : aucune page de l'app n'en a. Les vrais fichiers
// statiques sont exclus par le matcher ; ce qui arrive ici n'existe pas et Next rend sa 404 HTML. Elle
// reçoit la CSP, sans passer par l'auth : pas de redirection vers /login pour une icône absente (iOS
// demande /apple-touch-icon.png d'office). Aucune donnée n'est exposée, la 404 n'utilise que le layout
// racine.
const FILE_LIKE_PATH = /\.[^/]+$/;

// Page invitée `/l/<jeton>` : aucun compte, aucune session. Le middleware de Neon Auth n'est pas appelé (il ne
// lit ni ne pose aucun cookie ici, et ne redirige jamais les POST de Server Actions vers /login) ; la route reçoit
// la CSP à nonce, en plus stricte, et ses en-têtes propres (hors index, sans référent, sans cache).
// Un seul segment après `/l` : tout autre chemin (`/l/x/y`, `/l`) est une route ordinaire, derrière la connexion.
const GUEST_PATH_PATTERN = new RegExp(`^${GUEST_LIST_PATH}/[^/]+/?$`);
function isGuestPath(pathname: string) {
  return GUEST_PATH_PATTERN.test(pathname);
}

let middleware: ((request: NextRequest) => Promise<Response>) | undefined;

export default async function proxy(request: NextRequest) {
  middleware ??= getAuth().middleware({
    loginUrl: LOGIN_PATH,
    publicRoutes: PUBLIC_ROUTES,
  });
  const guestPage = isGuestPath(request.nextUrl.pathname);
  // Section `lists` (`/lists/*`) : une seule CSP pour Courses, Wishlist et Bucket, pour que le passage de l'une à
  // l'autre se fasse côté client (spec listes-navigation). La page invitée n'en fait pas partie.
  const listsSection =
    !guestPage && cspSection(request.nextUrl.pathname) === "lists";
  const nonce = createNonce();
  const policy = contentSecurityPolicy({
    nonce,
    isDevelopment: process.env.NODE_ENV === "development",
    // Origine du DSN seulement (https, URL valide), rien si SENTRY_DSN est absente.
    sentryOrigin: sentryDsnOrigin(process.env.SENTRY_DSN),
    guestPage,
    // Origines Ably : page invitée et section `lists` (le canal s'ouvre aux Courses).
    realtime: guestPage || listsSection,
    // Images distantes : section `lists` (hôtes revérifiés à l'enregistrement par checkImageUrl).
    remoteImages: listsSection,
  });
  const headers = new Headers(request.headers);
  headers.set("content-security-policy", policy);
  // Marqueur interne, toujours écrasé : readCspNonce ne lit le nonce que s'il vient d'ici.
  headers.set(CSP_NONCE_MARKER_HEADER, nonce);
  // Section de la requête pour le layout racine : toujours posée par ici, jamais celle du client. Absente
  // sur la page invitée (aucun marqueur, aucun garde-fou), où une valeur envoyée par le client est retirée.
  if (guestPage) headers.delete(CSP_SECTION_HEADER);
  else headers.set(CSP_SECTION_HEADER, cspSection(request.nextUrl.pathname));
  // Le SDK transmet au rendu les en-têtes de la requête qu'il reçoit (NextResponse.next({ request })).
  let response =
    guestPage || FILE_LIKE_PATH.test(request.nextUrl.pathname)
      ? NextResponse.next({ request: { headers } })
      : await middleware(new NextRequest(request, { headers }));
  if (isServerActionCall(request) && isLoginRedirect(response)) {
    response = passThrough(response, headers);
  } else if (isLoginRedirect(response)) {
    response = withReturnPath(response, request);
  }
  response.headers.set("content-security-policy", policy);
  if (guestPage) {
    for (const { key, value } of GUEST_PAGE_HEADERS)
      response.headers.set(key, value);
  }
  // Section `lists` : aucun référent vers les tiers (l'URL de la page ne part pas chez eux), mais `same-origin` et non
  // `no-referrer` : le fetch d'une Server Action doit porter son Referer, d'où `redirectToLogin` tire le `next`
  // (QA-1). Chaque image garde `referrerPolicy="no-referrer"` (WishlistImage). Autres routes : en-tête commun.
  if (listsSection) response.headers.set("referrer-policy", "same-origin");
  return response;
}

// Appel de Server Action par le client de Next : POST avec l'en-tête Next-Action.
function isServerActionCall(request: NextRequest) {
  return request.method === "POST" && request.headers.has("next-action");
}

function isLoginRedirect(response: Response) {
  const location = response.headers.get("location");
  return (
    response.status >= 300 &&
    response.status < 400 &&
    location !== null &&
    new URL(location, "http://localhost").pathname === LOGIN_PATH
  );
}

/**
 * Page sans session (BRAIN-48) : le SDK renvoie vers /login sans le chemin demandé. On reconstruit le
 * `Location` : URL du SDK, paramètres vidés, puis `next` = chemin filtré par `returnPath` (seul filtre),
 * sauf `/` et la page d'accueil, qui reviennent d'eux-mêmes. Statut et cookies du SDK conservés.
 */
function withReturnPath(redirect: Response, request: NextRequest) {
  const url = new URL(redirect.headers.get("location")!, request.url);
  url.search = "";
  const next = returnPath(request.nextUrl.pathname, appOrigin(request.headers));
  if (next !== null && next !== "/" && next !== HOME_PATH) {
    url.searchParams.set("next", next);
  }
  const response = new NextResponse(null, {
    status: redirect.status,
    headers: redirect.headers,
  });
  response.headers.set("location", url.toString());
  return response;
}

/**
 * Server Action sans session (QA-1) : un 307 vers /login serait suivi par le fetch du client, /login
 * répondrait sans flux RSC et le client afficherait un échec au lieu de naviguer. L'action passe donc :
 * elle appelle elle-même requireSession (règle frontend.md « Session », vérifiée par
 * tests/lint/unguarded-actions.ts), qui renvoie vers /login par `redirect`, que le client de Next suit.
 * La garde des actions n'a jamais été le proxy (garde optimiste) mais requireSession, posée en première
 * instruction de chaque action non publique ; les pages restent redirigées ici comme avant.
 * Les cookies posés par le SDK (effacement du cache de session périmé) sont conservés.
 */
function passThrough(redirect: Response, headers: Headers) {
  const response = NextResponse.next({ request: { headers } });
  for (const cookie of redirect.headers.getSetCookie()) {
    response.headers.append("set-cookie", cookie);
  }
  return response;
}

export const config = {
  matcher: [
    // Exclus : seulement les fichiers statiques réellement servis (assets du build, optimiseur d'images,
    // favicon, manifeste, icônes de public/icons, listées par nom et vérifiées par src/proxy.test.ts).
    // Tout le reste passe ici, y compris une URL à extension inexistante : sa 404 HTML porte la CSP.
    // Littéral obligatoire : Next lit le matcher statiquement au build.
    "/((?!_next/static/|_next/image|favicon\\.ico$|manifest\\.webmanifest$|icons/(?:icon-192|icon-512|icon-maskable-512|apple-touch-icon)\\.png$).*)",
  ],
};
