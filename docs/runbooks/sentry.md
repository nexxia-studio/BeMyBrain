# Sentry (erreurs)

Dernière vérification : 2026-11-18 (tâche 19 du plan socle).

## Projet
- Projet `bemybrain`, organisation `nexxia-studio`, région UE. Configuré à la main, sans wizard ni CLI Sentry.
- Formule gratuite. Source maps reportées (BRAIN-35) : piles d'appels minifiées côté navigateur.

## Activation
- Actif seulement si `SENTRY_DSN` a une origine `https://*.sentry.io` (même règle que la CSP, `sentryDsnOrigin`) ET `VERCEL_ENV` vaut `production` ou `preview`. Un DSN mal formé ou hors sentry.io laisse Sentry inactif, sans erreur. Environnement Sentry = `VERCEL_ENV`.
- `SENTRY_DSN` posée par Antoine dans Vercel. Inactif en local, en CI, sous Vitest et Playwright.
- Le DSN est figé au build (clé `env` de `next.config.ts`), pas lu au runtime. La variable doit être cochée pour Production ET Preview (toutes les branches). Après tout changement de la variable : redéployer, sinon l'ancien build garde l'ancienne valeur.
- Garde-fou (`src/lib/sentry-build-guard.ts`) : un build Vercel `production` ou `preview` sans `SENTRY_DSN` valide (https, `*.sentry.io`) échoue, avec un message qui n'affiche pas la valeur. Aucun effet en local, en CI ni en `vercel dev`.
- Même garde-fou, CLI Sentry : le build Vercel échoue si `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_RELEASE` ou `SENTRY_URL` est définie, si la commande de build contient `--webpack`, ou si le build n'est pas fait par Turbopack (`TURBOPACK` absente, `0` ou `false` ; `next build` la pose à `auto` par défaut, avant de lire `next.config.ts`). Le message nomme la variable, jamais sa valeur. À lever volontairement avec BRAIN-35 (source maps).
- Plugin webpack de Sentry coupé (`webpack.disableSentryConfig` dans `next.config.ts`) : un `next build --webpack` n'appelle jamais la CLI. Sans effet sur notre build (Turbopack).
- Sentry coupé pendant `next build` : serveur et edge ne s'initialisent pas quand `NEXT_PHASE` vaut `phase-production-build` (posée par Next pour le prérendu). Next ignore déjà `register()` dans cette phase : seconde sécurité.
- Pas de tunnel : `tunnelRoute: false` explicite dans `next.config.ts`. Sans lui, le SDK crée seul une route `/sentry-tunnel` sur les builds Vercel. Avertissement de dépréciation de l'option au build : attendu.
- Options communes : `src/lib/sentry-options.ts`. Navigateur : `src/lib/sentry-client.ts` (SDK chargé à la demande). Serveur : `sentry.server.config.ts`, `sentry.edge.config.ts`, `src/instrumentation.ts`.

## Données personnelles
- Aucune : `dataCollection` tout coupé (ni IP, ni cookies, ni corps, ni query string), en-têtes en liste blanche, `user` réduit à `id`, messages masqués.
- Fils d'Ariane : un clic est réduit au type d'élément (`button`, sans libellé, id, classe ni composant) ; une URL d'un autre site est réduite à son origine, une URL de l'app à son chemin, sans query ni fragment ; un hôte Neon devient `https://[neon]`, une URL hors http(s) (`blob:`, `data:`) est retirée.
- IP non stockée côté projet Sentry (réglage du projet). Pas de session replay, pas de tracing.

## Ce que Sentry déduit côté serveur (constaté sur BEMYBRAIN-1, preview, 2026-11-18)
- L'IP de connexion arrive toujours chez Sentry : c'est l'adresse réseau de la requête, aucun SDK ne peut l'éviter.
- IP, deux verrous : le SDK envoie `infer_ip: "never"` (`dataCollection.userInfo: false`, testé dans `src/lib/sentry-client-envelope.test.ts`), et « Prevent Storing of IP Addresses » est actif sur le projet. Résultat constaté : `user.ip_address` vide.
- Géolocalisation : Sentry calcule `user.geo` (pays, ville, région) à partir de l'IP de connexion, même avec les deux verrous IP (doc Sentry, « Server-Side Scrubbing », section Geographic Information). Constaté : FR, Paris. Le SDK ne peut pas l'empêcher : le calcul a lieu à l'ingestion.
- Parade documentée par Sentry : règle d'Advanced Data Scrubbing `[Remove] [Anything] from [$user.geo.**]`, posée sur le projet `bemybrain` seulement (Settings → Projects → bemybrain → Security & Privacy). Choix par projet, pas d'organisation (décision d'Antoine, 2026-11-18) : les autres projets Nexxia ne sont pas touchés, et un nouveau projet ne l'hérite pas. À reposer sur chaque projet qui en a besoin.
- Déduits aussi de l'en-tête User-Agent : navigateur, système, modèle d'appareil (ex. Chrome Mobile, Android 16, Pixel 10). Fuseau et langue viennent du contexte `culture` envoyé par le SDK.
- Fils d'Ariane : Sentry remplace par `[Filtered]` les valeurs qui ressemblent à un secret (constaté sur deux URL de requêtes `fetch`).

## Jeton de partage des listes (`/l/<jeton>`)
- Chez Sentry : `/l/<jeton>` devient `/l/[token]` dans tout événement serveur et navigateur (`maskGuestToken`, `src/lib/sentry-options.ts`) : URL de requête, `request_path`, transaction, messages, exceptions, tags, fils d'actions, spans, contexte de trace. `extra` est retiré entier, `referer` n'est pas gardé.
- Limite assumée, hors de notre contrôle : les journaux d'exécution de Vercel enregistrent le chemin de chaque requête, donc l'URL `/l/<jeton>` en clair. Accès réservé à Antoine (spec listes, Q13) ; au pire, un jeton permet d'ajouter et de cocher sur une liste de courses.
- Rotation : « Régénérer » dans la feuille Partager révoque l'ancien lien (il cesse de marcher aussitôt) ; un jeton lu dans un journal Vercel est alors sans effet.
- À rouvrir si le partage s'étend à des tiers moins proches : jeton dans le fragment d'URL (`/l#<jeton>`, jamais envoyé au serveur), au prix du rendu serveur (Q13).

## Alerte
- Une seule règle : « BeMyBrain production : nouvelle erreur ou régression → e-mail », environnement `production` seulement, au plus toutes les 5 min.
- Aucune alerte pour les previews ni le local.

## Limite
- Navigateur : le SDK est chargé après le démarrage de la page (hors bundle initial). Une erreur du navigateur survenue avant la fin de ce chargement n'est pas captée.
- Serveur : toutes les erreurs sont captées (rendu, Server Action, route), sans délai.
