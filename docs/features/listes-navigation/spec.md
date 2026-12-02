# Spec — Passage entre Courses, Wishlist et Bucket List sans rechargement

**Créée le** : 2026-12-02 · **Statut** : validée · **Plan** : `plan.md` · **Ticket** : Refs BRAIN-100 (section Navigation, décisions du 02/12) `[security]`

## Objectif
Antoine passe d'une liste à l'autre (Courses, Wishlist, Bucket List) par le contrôle segmenté sans que la page se recharge. Dans les trois listes, les images de la Wishlist s'affichent et le temps réel des Courses est connecté, quelle que soit la page d'où il arrive.

## Cause établie (diagnostic du 2026-12-02)
- La CSP est posée par `src/proxy.ts` sur chaque **document**. Une navigation côté client (`next/link`, `router.push`, `redirect()`) garde la CSP du document de départ.
- Aujourd'hui, la CSP diffère d'une liste à l'autre. `/lists/shopping` : origines Ably dans `connect-src`. `/lists/wishlist` : `img-src https:` et `Referrer-Policy: same-origin`. `/lists/bucket` : CSP de base. D'où le contrôle segmenté en `<a>`, avec rechargement complet (`ListsSegments.tsx`).
- Entrées dans `/lists/*` relevées :

  | Entrée | Navigation | CSP active après |
  | --- | --- | --- |
  | Contrôle segmenté (`ListsSegments`) | `<a>`, document | celle de la cible |
  | Tuile Wishlist (`WishlistTile`) | `<a>`, document | celle de la Wishlist |
  | Tuile Courses (`ShoppingTile`) | `next/link`, client | celle du tableau de bord, **sans Ably** |
  | Barre d'onglets, barre latérale (`NavLink` → `/lists` → `/lists/shopping`) | client | celle de la page de départ, **sans Ably** |
  | Palette (`router.push`, `NAV_ITEMS` → `/lists`) | client | celle de la page de départ, **sans Ably** |
  | Connexion vers `/lists/wishlist` (`signIn` → `{ reload }`, `FullReload`) | document | celle de la Wishlist |
  | Connexion vers `/lists/shopping` ou `/lists/bucket` (`redirect(next)`) | client | celle de `/login` |
  | Redirections serveur (`/lists` → `/lists/shopping`, layout Pro → `/dashboard`) | client après une navigation client, HTTP sinon | variable |
- **Bug actuel** : en arrivant sur les Courses par l'onglet, la barre latérale, la tuile ou la palette, le SDK Ably est bloqué par `connect-src`, donc le temps réel est coupé. Il ne reste que le rattrapage à l'ouverture.

## Décision
1. **Une seule CSP pour la section `/lists/*`** (chemins sous `/lists`, `/lists` compris) : `img-src` avec `https:`, `connect-src` avec les origines Ably, `Referrer-Policy: same-origin`. Les images gardent `referrerPolicy="no-referrer"`.
2. **La page invitée `/l/*` reste hors de tout** : CSP stricte (`img-src 'self'`), en-têtes invités, aucun marqueur de section, aucun garde-fou.
3. **Garde-fou de section** (option 1 choisie par Antoine) :
   - Le proxy classe chaque requête dans une section (`lists` ou `default`) par une fonction unique, partagée avec le client (module sans zod). Il pose cette section dans un en-tête de requête interne, **toujours écrasé** : toute valeur envoyée par le client est remplacée, comme pour le marqueur de nonce.
   - Le layout racine lit cet en-tête et l'écrit sur `<html data-csp-section>`. Il ne l'écrit jamais pour `/l/*`.
   - Un composant client du layout racine relève cette valeur **une seule fois par document**, au chargement. Il ne la relit jamais, pour qu'un `router.refresh()` ou une réponse RSC ne puisse pas la changer. À chaque changement de chemin, il compare la section du chemin à celle du document. Si elles diffèrent, ou si le marqueur est absent ou inconnu, il recharge la page (`location.reload()`). **Jamais d'élargissement côté client.**
   - Pas de boucle : après le rechargement, le document vient du proxy avec la bonne section, et le garde-fou ne fait rien.
   - Le garde-fou s'applique dans les deux sens. En entrant dans `/lists/*`, la page recharge, et les images et le temps réel fonctionnent. En sortant, elle recharge aussi, et les autres pages retrouvent leur CSP fermée.
   - Les liens connus qui entrent dans la section ou en sortent passent en chargement complet du document (barre d'onglets, barre latérale, tuiles, palette), pour éviter un double rendu. Le garde-fou couvre le reste (`redirect()`, liens futurs).
4. **Contrôle segmenté en `next/link`** : la navigation reste dans la section, côté client, sans rechargement.
5. **Connexion** : `signIn` renvoie `{ reload }` et `/login` rend `FullReload` pour **tout** `next` dans `/lists/*`, plus seulement la Wishlist.
6. **ADR-011, point 8** : amendement daté du 2026-12-02 dans le même fichier et dans la même PR, avec la raison (une CSP par section, navigation client) et le garde-fou. Pas de nouvelle ADR.
7. **Description de la PR** : cite le bug corrigé « temps réel des Courses bloqué en arrivant par l'onglet ou la tuile », avec le test e2e qui le prouve. « Refs BRAIN-100 », sans numéro dans le titre ni la branche.

## Hors périmètre
- Copier les images dans notre stockage pour refermer `img-src` : à la commercialisation (BRAIN-100).
- Fiches, notes, filtres, classement automatique : PR suivante de BRAIN-100.
- CSP des pages hors section : inchangée.
- Tuile Bucket au tableau de bord et commandes de palette vers Wishlist ou Bucket : aucune n'existe, aucune n'est ajoutée.
- `docs/handoff.md` : non modifié.
- Migration, table, RLS : aucune.

## Critères d'acceptation
**CSP (unitaires, `tests/security/csp-routes.test.ts`, `src/proxy.test.ts`)**
- [ ] `/lists`, `/lists/shopping`, `/lists/wishlist`, `/lists/bucket` (avec ou sans slash final) : `img-src` contient `https:`, `connect-src` contient les origines Ably, `Referrer-Policy: same-origin`.
- [ ] `/l/<jeton>` : CSP, `Referrer-Policy: no-referrer` et en-têtes invités identiques à avant (`img-src 'self'`, Ably, `no-store`, noindex). Aucun en-tête de section.
- [ ] `/dashboard`, `/tasks` et `/login` : CSP identique à avant (ni `https:` dans `img-src`, ni Ably), Referrer-Policy commun.
- [ ] Ce qui ressemble à la section sans en être reste hors section : `/listsx`, `/lists-old`, `/l`, `/l/a/b`.
- [ ] En-tête de section de la requête : toujours celui du proxy, même si le client en envoie un (`lists` forgé sur `/dashboard` → `default`).

**Garde-fou (unitaires)**
- [ ] Section du document = section du chemin → aucun rechargement. Différente, absente ou inconnue → un seul rechargement.
- [ ] Marqueur lu une seule fois : le modifier après le montage ne change pas la décision.

**e2e**
- [ ] Courses → Wishlist → Bucket → Courses par le contrôle segmenté : le marqueur posé sur `window` survit à chaque passage, aucun chargement de document.
- [ ] Wishlist atteinte depuis Courses : une image `https://img.e2e.test/p.png` (`probeRemoteImage`) se charge.
- [ ] Courses atteintes depuis la Wishlist : le temps réel est connecté. Une ligne ajoutée par un second contexte apparaît sans rechargement.
- [ ] Entrée depuis `/dashboard` par la barre d'onglets ou la barre latérale (selon la largeur), par la tuile Courses et par la palette : **exactement un** chargement de document, puis temps réel connecté sur les Courses. **Bug actuel corrigé.**
- [ ] Sortie vers `/dashboard` par la barre d'onglets : un chargement de document, la CSP du document n'a ni `https:` ni Ably.
- [ ] Retour arrière (bfcache ou navigation client) entre `/dashboard` et `/lists/wishlist`, dans les deux sens : la page affichée a la CSP de sa section (image distante refusée sur `/dashboard`, acceptée sur la Wishlist), sans boucle.
- [ ] `e2e/retour-apres-connexion.spec.ts` : `REMOTE_IMAGE_LIST_PAGES` = `/lists/shopping`, `/lists/wishlist`, `/lists/bucket`. Après connexion, le document porte la CSP de la section et l'image se charge.
- [ ] `e2e/listes-envies.spec.ts` : les tests « par rechargement complet » du contrôle segmenté sont inversés (sans rechargement), et le test « image refusée sur Bucket et Courses » est retiré ou inversé.
- [ ] `/l/<jeton>` : e2e invités existants verts, sans changement.

## Scénarios utilisateur (joués par /qa)
1. **Passer d'une liste à l'autre** : Antoine, sur les Courses, touche Wishlist, puis Bucket, puis Courses. Aucun écran blanc ni rechargement visible, et les images de la Wishlist s'affichent. Variante mobile : oui (iPhone, preview).
2. **Courses en temps réel depuis l'onglet** : depuis le tableau de bord, il touche l'onglet Listes. Les Courses s'ouvrent après un seul rechargement. Un article ajouté depuis un autre appareil apparaît seul. Variante mobile : oui.
3. **Sortie de la section** : depuis la Wishlist, il touche l'onglet Tableau de bord. La page s'ouvre normalement. Variante mobile : oui.
4. **Lien direct après connexion** : déconnecté, il ouvre `/lists/bucket`, se connecte, et arrive sur la Bucket List. Le passage vers la Wishlist affiche les images. Variante mobile : oui.
5. **Lien invité** : un invité ouvre `/l/<jeton>`. La liste fonctionne comme avant. Variante mobile : oui.

## Données et sécurité
- Tables : aucune. Migration : aucune. RLS : inchangée.
- Argent / paiement : non. CSP et en-têtes : oui → tâches `[security]`, `security-auditor` après leur reviewer.
- Risque accepté (BRAIN-100) : `img-src https:` et les origines Ably s'appliquent à toute la section, et plus seulement à la page qui en a besoin. Limites : pas de `script-src` élargi, nonce inchangé, Ably en `connect-src` seulement.
- À auditer : `/l/*` intact, marqueur de section impossible à forger par le client, aucun cas où le garde-fou élargit au lieu de recharger, aucune boucle de rechargement.

## UI
- Écrans concernés : contrôle segmenté des listes, sans changement visuel. Aucune maquette.

## Questions ouvertes
- Aucune bloquante.
