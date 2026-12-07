# Plan — Passage entre Courses, Wishlist et Bucket List sans rechargement

**Spec** : `spec.md` · **Branche** : `feat/listes-navigation-sans-rechargement` (worktree `bemybrain-listes-nav`) · **Créé le** : 2026-12-02 · Refs BRAIN-100

Aucune migration, aucune nouvelle dépendance. `docs/handoff.md` : interdit.

## Conventions communes
- **Section** : `lists` pour `/lists` et ses sous-chemins (`/^\/lists(\/.*)?$/`, sans `/listsx` ni `/lists-old`). `default` pour toute autre page, sauf la page invitée. Page invitée `/l/<un segment>` : **hors mécanisme**, sans section.
- **Fonction unique** : `cspSection(pathname): "lists" | "default"` dans `src/lib/csp-section.ts`. Module sans zod ni import serveur, importable côté client. Le proxy, la connexion, le garde-fou et les liens l'utilisent tous. La détection de `/l/*` reste celle du proxy (`isGuestPath`).
- Tests ciblés pendant les tâches. Suite complète une seule fois, à la tâche 8.

## Tâches
- [ ] **1. Une seule CSP pour la section `/lists/*`** [security]
  - Fichiers : `src/lib/csp-section.ts` (nouveau), `src/lib/security-headers.ts` (retirer `isShoppingPath` et `isWishlistPath` une fois sans usage, ou les garder si la tâche 4 en a encore besoin, puis les retirer à la tâche 4), `src/proxy.ts`.
  - Proxy : `remoteImages` = section `lists`. `realtime` = page invitée OU section `lists`. `Referrer-Policy: same-origin` pour toute la section. Page invitée strictement inchangée.
  - Tests d'abord : `src/lib/csp-section.test.ts` (`/lists`, `/lists/`, `/lists/shopping`, `/lists/wishlist/x`, `/lists/bucket` → `lists` ; `/listsx`, `/lists-old`, `/dashboard`, `/login`, `/l`, `/l/a/b` → `default`). `tests/security/csp-routes.test.ts` : les quatre chemins de la section ont `https:` dans `img-src`, Ably dans `connect-src` et `same-origin`. `/l/<jeton>` : CSP et en-têtes invités identiques à avant. `/dashboard`, `/tasks`, `/login` : ni `https:` ni Ably, Referrer-Policy commun. Inverser les cas existants « https: sur Wishlist seule » et « Ably sur Courses seule ».
  - Fini quand : tests verts, `pnpm typecheck` vert.

- [ ] **2. Marqueur de section posé par le serveur** [security]
  - Fichiers : `src/lib/csp-section.ts` (`CSP_SECTION_HEADER = "x-bmb-csp-section"`), `src/proxy.ts`, `src/app/layout.tsx`.
  - Proxy : sur toute requête non invitée, `headers.set(CSP_SECTION_HEADER, cspSection(pathname))`, toujours écrasé, comme `CSP_NONCE_MARKER_HEADER`. Sur `/l/*` : `headers.delete(CSP_SECTION_HEADER)`, pour qu'un client ne puisse pas l'injecter.
  - Layout racine : lit l'en-tête. Valeur `lists` ou `default` → `<html data-csp-section=…>` et rend `<CspSectionGuard />` (tâche 3). Absent ou inconnu → ni attribut ni garde-fou : cas de la page invitée, ou d'une requête hors proxy, qui n'a alors aucune CSP élargie.
  - Tests d'abord : `src/proxy.test.ts` (en-tête forgé `lists` sur `/dashboard` → `default` transmis au rendu ; en-tête forgé sur `/l/<jeton>` → retiré). `src/app/layout.test.ts` (attribut présent pour `lists` et `default`, absent sans en-tête ou pour une valeur inconnue, garde-fou rendu seulement avec une valeur valide).
  - Fini quand : tests verts.

- [ ] **3. Garde-fou de section côté client** [security]
  - Fichiers : `src/components/csp/CspSectionGuard.tsx` (nouveau, `"use client"`), `src/lib/csp-section.ts` (`documentSectionMismatch(documentSection, pathname)` pure).
  - Comportement : au premier montage, relève **une seule fois** `document.documentElement.dataset.cspSection` (ref ou variable de module, jamais relue). À chaque `usePathname()`, si la valeur relevée est absente ou inconnue, ou si elle diffère de `cspSection(pathname)`, appelle `window.location.reload()`. Un seul appel par changement (drapeau). Aucune autre action : jamais d'élargissement côté client.
  - Pas de boucle : après le rechargement, le document a la section du chemin, et la comparaison est égale.
  - Tests d'abord : `src/lib/csp-section.test.ts` (table de `documentSectionMismatch`). `src/components/csp/CspSectionGuard.test.tsx` (jsdom, `next/navigation` mocké, `location.reload` espionné) : même section → aucun appel ; section différente → un appel ; marqueur absent ou inconnu → un appel ; attribut modifié après le montage → décision inchangée ; rendus répétés sur le même chemin → un seul appel.
  - Fini quand : tests verts.

- [ ] **4. Retour après connexion pour toute la section** [security]
  - Fichiers : `src/lib/auth/actions.ts` (`{ reload }` si `cspSection(next) === "lists"`), `src/app/(auth)/login/page.tsx` (`FullReload` pour la même condition), commentaires de `LoginForm.tsx` et `FullReload.tsx`. Retirer `isWishlistPath` et `isShoppingPath` de `security-headers.ts` s'ils n'ont plus d'usage.
  - `next` reste filtré par `returnPath`, sans aucun autre changement de validation.
  - Tests d'abord : tests existants de `signIn` et de `login/page` étendus à `/lists/shopping`, `/lists/bucket` et `/lists` (`reload`) ; `/tasks` et `/dashboard` restent en `redirect`.
  - Fini quand : tests verts.

- [ ] **5. Liens : navigation client dans la section, chargement complet pour y entrer ou en sortir**
  - Fichiers : `src/components/lists/ListsSegments.tsx` (`next/link`, commentaire d'en-tête réécrit), `src/components/shell/NavLink.tsx` (rend un `<a>` simple, avec le même retour de pression, quand `cspSection(href) !== cspSection(pathname courant)`), `src/components/bento/ShoppingTile.tsx` et `WishlistTile.tsx` (`<a>` : le tableau de bord est hors section), `src/components/command-palette/PalettePanel.tsx` (`window.location.assign(href)` au lieu de `router.push` quand la section change).
  - Tests d'abord : `ListsSegments` (liens client, `aria-current` inchangé), `NavLink` (`<a>` simple si la section change, `next/link` sinon), `PalettePanel` (assign ou push selon la section), `TabBar.test.tsx` et `Sidebar.test.tsx` mis à jour si besoin.
  - Fini quand : tests verts, aucun changement visuel.

- [ ] **6. e2e**
  - Fichiers : `e2e/listes-navigation.spec.ts` (nouveau, entrée ajoutée dans `scripts/ci/e2e-parts.json`, sur la part la plus légère), `e2e/listes-envies.spec.ts`, `e2e/retour-apres-connexion.spec.ts`, helpers de `e2e/csp.ts` si besoin.
  - Comptage des documents : `page.on("request")` avec `isNavigationRequest()` sur le cadre principal, plus un marqueur posé sur `window`.
  - Scénarios (`listes-navigation.spec.ts`) :
    1. Courses → Wishlist → Bucket → Courses par le contrôle segmenté : le marqueur survit, aucun document chargé.
    2. Wishlist atteinte depuis Courses : l'image de `probeRemoteImage` se charge.
    3. Courses atteintes depuis la Wishlist : temps réel connecté (un ajout depuis un second contexte apparaît sans rechargement).
    4. Depuis `/dashboard` : par la barre d'onglets à 390 px, par la barre latérale sur ordinateur, par la tuile Courses et par la palette, **exactement un** document chargé, puis temps réel connecté. C'est le bug actuel corrigé.
    5. Sortie de la Wishlist vers `/dashboard` par la navigation : un document chargé, CSP du document sans `https:` ni Ably.
    6. Retour arrière `/dashboard` ↔ `/lists/wishlist`, dans les deux sens : image distante refusée sur `/dashboard`, acceptée sur la Wishlist, aucune boucle (nombre de documents borné).
  - `listes-envies.spec.ts` : les tests « par rechargement complet » du contrôle segmenté passent à « sans rechargement ». « Image refusée sur Bucket et Courses » est inversé (acceptée dans la section) ou retiré si `listes-navigation` le couvre.
  - `retour-apres-connexion.spec.ts` : `REMOTE_IMAGE_LIST_PAGES = ["/lists/shopping", "/lists/wishlist", "/lists/bucket"]`.
  - Lancer sur `next start` (port libre, `E2E_BASE_URL`, `--workers=1`), `--project=desktop --project=mobile`. Plus `e2e/listes-partage.spec.ts` pour vérifier que `/l/*` n'a pas bougé.
  - Fini quand : ces fichiers sont verts.

- [ ] **7. Docs**
  - Fichiers : `docs/decisions/ADR-011-temps-reel-listes.md` (amendement daté du 2026-12-02 sous le point 8 : origines Ably et `img-src https:` sur toute la section `/lists/*`, la raison, le garde-fou, `/l/*` intact), `docs/gotchas.md` (corriger les entrées qui ne sont plus vraies : `img-src https:` actif après la sortie de la Wishlist, entrées en `<a>`, `FullReload` pour la Wishlist seule ; ajouter le garde-fou de section), `docs/features/listes/spec.md` et `plan.md` (renvoi vers cette feature là où ils décrivent la CSP par route). **Pas `docs/handoff.md`.**
  - Fini quand : plus aucune doc ne décrit l'ancien comportement comme actuel.

- [ ] **8. Suite complète et PR** (session principale)
  - `pnpm test`, `pnpm lint` (`qa-screenshots/` connu, hors PR), `pnpm typecheck`, `pnpm e2e` sur les fichiers touchés. La suite complète passe par la CI e2e.
  - PR « feat(listes): passage entre Courses, Wishlist et Bucket List sans rechargement ». Description : « Refs BRAIN-100 », cause, décision, bug corrigé « temps réel des Courses bloqué en arrivant par l'onglet ou la tuile » avec son test e2e, `/l/*` inchangé, aucune migration. Aucune fusion.
  - Donner à Antoine l'alias de branche de la preview Vercel et le parcours iPhone (scénarios de la spec).

## Ordre de relecture
- Tâches 1, 2, 3 et 4 : reviewer **une par une**, puis `security-auditor` après chacune. Points d'audit : `/l/*` intact, marqueur impossible à forger, aucun élargissement côté client, aucune boucle de rechargement, `returnPath` inchangé.
- Tâches 5, 6 et 7 : un seul bloc pour le reviewer (base = commit d'avant la tâche 5).

## Corrections QA

## Terminé
