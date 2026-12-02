# Spec — Retour sur la page demandée après connexion (BRAIN-48)

**Créée le** : 2026-12-02 · **Statut** : validée · **Plan** : `plan.md` · **Ticket** : BRAIN-48 `[security]`

## Objectif
Antoine ouvre un lien direct (`/tasks/<id>`, `/lists/wishlist`) sans être connecté : après la connexion, il arrive sur la page demandée, pas sur `/dashboard`.

## Cause établie (diagnostic du 2026-12-02)
- Sans session, le middleware Neon Auth appelé par `src/proxy.ts` répond 307 vers `/login`. Le SDK (`node_modules/@neon/auth/dist/server.js`, `processAuthMiddleware`) construit `new URL(loginUrl, requestUrl)` et n'y recopie que les paramètres de la page d'origine : jamais le chemin demandé.
- Côté app, `redirectToLogin` (`src/lib/session.ts`) n'ajoute `next` que pour une Server Action (Referer). Au rendu d'une page, rien.
- `/login` sans `next` → `signIn` renvoie vers `HOME_PATH` (`/dashboard`).
- Déjà en place (QA-1) : `/login` lit `next`, le filtre par `returnPath`, le passe à `LoginForm` ; `signIn` le revalide (`returnPath` + `appOrigin`) ; Wishlist en rechargement complet (`FullReload`, `{ reload }`).

## Hors périmètre
- Session présente mais jeton refusé au rendu (`redirectIfRejectedToken` du layout `(app)`, rotation de clé, jeton invalide) : reste sans `next`, retour sur `/dashboard`. Comportement actuel, sans risque. Le corriger demanderait un en-tête interne posé par le proxy et lu par `redirectToLogin`.
- Paramètres d'URL et fragment de la page demandée : jetés (seul le chemin revient).
- Passage des Server Actions (`passThrough`) et page invitée `/l/*` : inchangés.
- Extension de la CSP d'images à Courses et Bucket List : PR suivante (BRAIN-100). Le test e2e est écrit pour l'accueillir.
- `docs/handoff.md` : non modifié (session BRAIN-102 en cours).

## Critères d'acceptation
- [ ] GET `/tasks/<id>` sans session → 307, `Location` = `/login?next=%2Ftasks%2F<id>`.
- [ ] Paramètres de la page d'origine jetés : `Location` = `/login` + `next` seul, rien d'autre. `/tasks?next=//evil.com` sans session → `Location` exactement `/login?next=%2Ftasks`.
- [ ] `/` et `/dashboard` sans session → `Location` = `/login` sans aucun paramètre.
- [ ] Chemin refusé par `returnPath` (ex. `%2F` encodé dans le chemin) ou origine introuvable (`appOrigin` null) → `/login` sans paramètre.
- [ ] Server Action sans session : réponse inchangée (passage, `next` tiré du Referer par `redirectToLogin`).
- [ ] `/l/<jeton>` : inchangé (pas d'appel au middleware, pas de redirection).
- [ ] Un seul filtre : `returnPath` (avec `appOrigin`). Aucune autre fonction de validation.
- [ ] `returnPath` → null pour `https://app@evil.test/`, `/./login`, `/../login` (en plus des cas existants). `/login?next=` avec `//evil.com`, `https://evil.com`, `/\evil`, `%2F%2Fevil.com`, `/%2F%2Fevil`, `/login` → connexion puis `/dashboard`.
- [ ] e2e, navigateur sans session : ouvrir `/tasks`, se connecter → arrivée sur `/tasks`.
- [ ] e2e, navigateur sans session : ouvrir `/lists/wishlist`, se connecter → arrivée sur `/lists/wishlist` par un vrai rechargement : la réponse du document porte une CSP dont `img-src` contient `https:`, et une image `https://img.e2e.test/p.png` (servie par `page.route`) se charge (`naturalWidth > 0`). Test paramétré par la liste des pages `/lists/*` à images distantes (Wishlist seule aujourd'hui).
- [ ] e2e, vérification seulement : session perdue puis navigation côté client vers une autre page (requête RSC) → `/login?next=<page>`. Si le résultat diffère : diagnostic, signalé à Antoine, aucun correctif d'office.

## Scénarios utilisateur (joués par /qa)
1. **Lien direct vers une tâche** — Antoine, déconnecté, ouvre `/tasks/<id>`, se connecte, arrive sur le détail de cette tâche. Variante mobile : oui (iPhone, preview).
2. **Lien direct vers la Wishlist** — déconnecté, ouvre `/lists/wishlist`, se connecte, arrive sur la Wishlist avec ses images. Variante mobile : oui.
3. **Lien piégé** — déconnecté, ouvre `/login?next=//evil.com`, se connecte, arrive sur `/dashboard`. Variante mobile : non.
4. **Accueil** — déconnecté, ouvre `/`, se connecte, arrive sur `/dashboard` ; l'adresse de `/login` n'a pas de `next`. Variante mobile : non.

## Données et sécurité
- Tables touchées : aucune. Migration : aucune. RLS : inchangée.
- Argent / paiement : non. Auth : oui → tâche `[security]`, `security-auditor` après le reviewer (redirection ouverte, injection d'en-tête dans `Location`, boucle `/login` ↔ `/dashboard`).
- Garde-fous : `next` = chemin seul, filtré par `returnPath`, encodé par `URLSearchParams` ; revalidé une seconde fois à la connexion (inchangé).

## UI
- Écrans concernés : aucun changement visuel.

## Questions ouvertes
- Aucune bloquante. Résultat de la vérification RSC (navigation côté client) à rapporter à Antoine.
