# Architecture — BeMyBrain

<!-- Court et à jour vaut mieux que complet et faux. Mis à jour par scribe quand un module, une table ou un flux change. -->

## Vue d'ensemble
Application Next.js (App Router) hébergée sur Vercel. Données dans une seule base Neon (Postgres), accédée côté serveur avec Drizzle.
Un compte = un `workspace`. V1 : un seul workspace (Antoine). Aucun paiement en V1.
Isolation entre comptes par double verrou : RLS dans la base + filtre dans le code (ADR-002). Connexion : Managed Better Auth de Neon (ADR-003).
Chaque module métier vit dans `src/modules/<module>/` et expose ses lectures et écritures ; l'interface ne parle jamais à la base directement.

## Modules
| Module | Dossier | Rôle | Dépend de | État |
| --- | --- | --- | --- | --- |
| socle | `src/app`, `src/db`, `src/modules/core` | login, workspace, contextes Privé/Pro, coque bento | Neon, auth | clos 2026-11-18 |
| tasks | `src/modules/tasks` | to-do unifiée Privé / Trustup / Nexxia, tags | socle | tranche 1 livrée 2026-11-20 |
| shopping | `src/modules/shopping` | liste de courses par rayon, correction mémorisée, ordre des rayons, partage par lien, temps réel (`share.ts`, `realtime.ts`, `channel-name.ts`) | socle | PR A livrée (#19) ; PR B codée 2026-11-29, non fusionnée |
| wishlist | `src/modules/wishlist` | souhaits (lien, prix en `price_cents`, priorité, catégorie, acheté), aperçu de lien côté serveur (`ip-guard.ts`, `link-preview.ts`), image (`image.ts`, `image-url.ts`) | socle, categories | PR C (#25), e2e verts |
| bucket | `src/modules/bucket` | bucket list (catégorie, date visée, faits) | socle, categories | PR C (#25), e2e verts |
| categories | `src/modules/categories` | table de catégories commune à la wishlist et à la bucket list (renommables, « Autre » fixe, jeux de base dans `base.ts`) | socle | PR C (#25), e2e verts |
| finance | `src/modules/finance` | budget, transactions, investissements, assurances, mobilier | socle | plus tard |

Les autres modules sont listés dans `docs/roadmap.md` et n'entrent ici qu'au moment de leur spec.

## Tables principales
| Table | Tenant | Rôle | Notes |
| --- | --- | --- | --- |
| `workspaces` | — | un compte | |
| `workspace_members` | `workspace_id` | lien utilisateur ↔ workspace, rôle, langue | `role` et `locale` en `text` + CHECK (ADR-007) |
| `contexts` | `workspace_id` | Privé, Trustup, Nexxia… | `kind` : `private` ou `pro` ; `color` : `neutral`, `warm` ou `indigo` (CHECK) ; l'utilisateur crée les siens |
| `tasks` | `workspace_id` | tâches, sous-tâches (`parent_id`), côté, espace, corbeille (`deleted_at`) | pas de DELETE (RLS) ; `origin` non modifiable |
| `tags` | `workspace_id` | étiquettes de tâches | pas de DELETE (RLS) |
| `task_tags` | `workspace_id` | lien tâche ↔ tag | |
| `shopping_lists` | `workspace_id` | la liste de courses du workspace (une seule) | migration 0011 ; porte `rev`, incrémenté à chaque écriture |
| `shopping_items` | `workspace_id` | articles : libellé, rayon (`aisle_key`, CHECK), coché, auteur (`added_by_guest`) | migration 0011 ; 80 caractères en base (CHECK) ; 300 articles applicatif |
| `shopping_aisle_overrides` | `workspace_id` | correction d'un rayon mémorisée par libellé normalisé complet | migration 0011 |
| `shopping_aisle_order` | `workspace_id` | ordre des rayons choisi par l'utilisateur | migration 0011 ; ordre par défaut en code (`aisles.ts`) |
| `shopping_share_links` | `workspace_id` | lien de partage d'une liste : `token_hash` (jamais lisible par l'app), `token_ciphertext` (lecture du propriétaire seule), `revoked_at` ; un seul lien actif par liste | migration 0012 ; RLS, une policy par verbe ; `channel_id` sur `shopping_lists` tourne à chaque régénération ou révocation |
| `list_categories` | `workspace_id` | catégories de la wishlist et de la bucket list : `kind` (`wishlist` ou `bucket`), `key` stable (null si créée par l'utilisateur), nom (≤ 40) | migration 0016 ; unique `(workspace_id, kind, key)` ; la policy DELETE refuse « Autre » (`other`) ; une catégorie de base non renommée suit la langue, renommée elle est figée |
| `wishlist_items` | `workspace_id` | souhaits : titre, lien https, `image_url`, `price_cents` (0 à 100000000), priorité (CHECK), acheté, catégorie | migration 0016 ; `kind` figé par CHECK ; FK composite `(workspace_id, category_id, kind)` vers `list_categories` : une catégorie d'un autre `kind` ou d'un autre workspace est refusée par la base ; `category_id NOT NULL` ; `image_url` écrit par l'aperçu serveur seulement (aucun champ `imageUrl` dans les schémas des actions) |
| `bucket_items` | `workspace_id` | envies de vie : titre (≤ 120), catégorie, date visée (facultative, passée acceptée), fait | migration 0016 ; même FK composite avec `kind` ; RLS, une policy par verbe |

## Flux critiques
1. Connexion : écran login → auth → session serveur → `workspaceId` résolu → coque. Session expirée pendant une action → `/login?next=<chemin interne>` → retour sur la page (vers `/lists/*` : rechargement complet, voir 13).
2. Lecture d'un module : page serveur → `queries.ts` (filtre `workspace_id`) → rendu.
3. Accès base : seul `createPool` (`src/db/pool.ts`) crée un pool ; utilisé par `src/db/client.ts` (app), `src/db/admin.ts` (`withAdminTx`, seed) et `src/db/guest-db.ts` (invité, rôle `app_guest`, seules les fonctions `guest.*` sont appelables). Écouteur d'erreur posé sur chaque connexion. Toute transaction passe par `runTransaction` (`src/db/transaction-retry.ts`) : une nouvelle tentative unique si la connexion tombe avant le travail métier ; classement des erreurs de connexion par `src/db/connection-lost.ts`.
4. Chargement du tableau de bord et des listes : `loading.tsx` affiche le givre (CSS pur, `FrostTile`, `src/components/loading/`) aux tailles réelles de la grille ou de la liste, puis le contenu remplace le givre sans décalage.
5. Hauteurs des tuiles : après affichage, `TileHeightRecorder` (`src/components/bento/`) écrit le cookie `bmb-dashboard-tiles` (`Path=/dashboard`, 30 jours). `dashboard/loading.tsx` le lit ; `src/modules/dashboard/tile-heights.ts` valide la valeur (taille bornée, identifiants connus, 1 024 caractères au plus).
6. Reflet : une fois par session, à la fin de la révélation de la grille, un calque par tuile de verre balaie (GSAP, `transform` seul) ; rendu par `TileSurface`, animé par `bento-reveal.tsx`.
7. Courses : page serveur `/lists/shopping` → `queries.ts` du module `shopping` ; chaque écriture passe par une action du registre `shopping.*` (`src/modules/shopping/actions.ts`, ADR-009) → `mutations.ts`, qui range l'article (corrections mémorisées, puis dictionnaire de mots, sinon « Divers ») et incrémente `rev` de la liste. `rev` sert de signal de changement (temps réel de la PR B, ADR-011) ; la tuile Courses du tableau de bord lit `loadShoppingSummary`.
8. Partage invité : Antoine crée un lien (`src/app/(app)/lists/shopping/share-actions.ts`, web seulement, jamais l'assistant) ; la base ne garde que le hachage du jeton et, si `SHARE_TOKEN_KEY` est posée, son chiffrement (la feuille le réaffiche). La page `src/app/l/[token]/` (publique, `noindex`, `no-store`) n'a aucun compte : elle appelle les seules fonctions `guest.read_list`, `guest.read_overrides`, `guest.add_item`, `guest.set_checked` (migrations 0013, 0014) par le rôle `app_guest`, sans aucun droit de table. Lien inconnu, révoqué ou régénéré : même page d'erreur.
9. Temps réel (ADR-011) : après chaque écriture (app ou invité), le serveur publie `{ rev }` sur le canal `<env>:shopping:<channel_id>` (`runWebAction` ou `src/app/l/[token]/publish.ts`), après la transaction. Le client reçoit un jeton `subscribe` seul sur son canal, ouvre le SDK Ably en chargement différé, et relit la liste par les chemins sécurisés (rattrapage à la reconnexion, au premier plan, au retour réseau). Aucune donnée métier ne passe par Ably.
10. Catégories : un module commun `categories`, paramétré par `kind`. La page de chaque liste appelle `bootstrapListCategories` (`src/modules/categories/load.ts`, transaction d'écriture propre, `ensureBaseCategories` idempotent) avant de lister ; la lecture du registre n'écrit rien. Supprimer une catégorie reclasse ses éléments dans « Autre » (même workspace, même `kind`) dans la même transaction ; « Autre » est indestructible, y compris en base.
11. Wishlist, écritures : `wishlist.*`, `bucket.*` et les catégories sont des actions du registre (ADR-009), appelées par l'écran via `runWebAction`. Le canal `assistant` n'en reçoit que `wishlist.addItem`, `bucket.addItem` et les lectures ; `previewLink` n'est PAS au registre (appel réseau sortant), c'est une Server Action directe, limitée en débit par utilisateur. Les lectures `listItems` portent du texte tiers (titres de pages) : à traiter avant tout branchement de l'assistant.
12. Aperçu de lien (SSRF) : `fetchLinkPreview(url)` (`link-preview.ts`, Node seulement). https et port 443 seulement, pas d'identifiants dans l'URL. Le nom est résolu (A et AAAA) et refusé si une adresse est interdite (`ip-guard.ts` : privées, bouclage, lien-local, CGNAT, multicast, réservées, IPv4 mappée, métadonnées cloud). La connexion part vers l'adresse vérifiée (SNI du nom), jamais vers une seconde résolution. Redirections à la main (3 au plus, chaque saut revérifié), délai total 4 s, lecture ≤ 512 Kio, `text/html` seulement, aucun cookie. Seuls `link-preview.ts`, l'action d'aperçu et `service.ts` (`attachImage`) touchent l'image ; l'échec de l'aperçu ne bloque jamais l'ajout.
13. CSP par section `/lists/*` : une seule CSP pour `/lists` et ses sous-chemins (Courses, Wishlist, Bucket) : `img-src https:`, origines Ably dans `connect-src`, `Referrer-Policy: same-origin` (pas `no-referrer`, car le fetch d'une Server Action doit porter son Referer, d'où `redirectToLogin` tire le `next` de QA-1 ; chaque `<img>` garde `referrerPolicy="no-referrer"`). Section classée par `cspSection` (`src/lib/csp-section.ts`), posée par `src/proxy.ts` dans un en-tête interne, écrite sur `<html data-csp-section>` ; `CspSectionGuard` recharge la page quand on entre dans la section ou qu'on en sort. Dans la section, navigation client (`next/link`). Les liens connus (onglets, barre latérale, tuiles, palette) chargent eux-mêmes un document complet pour y entrer ou en sortir ; le garde-fou est le filet pour les autres. Connexion `/login?next=/lists/…` : `signIn` renvoie `{ reload }`, rechargement complet. La page invitée `/l/*` reste hors section. Voir ADR-011 (amendement du 2026-12-02) et `docs/features/listes-navigation/`. Risque résiduel : le nom d'hôte de l'image n'est pas résolu côté serveur ; proxy d'images = ticket noté.
14. Tuile Wishlist : `loadWishlistCount` (`src/modules/wishlist/load.ts`, nombre d'envies à acheter), côté Privé seulement, comme la tuile Courses ; pas de tuile Bucket List.

## Intégrations externes
| Service | Usage | Clé / config |
| --- | --- | --- |
| Neon | base de données | `DATABASE_URL` dans `.env` (jamais ici) ; rôle `app_guest` et `DATABASE_GUEST_URL` (invité, jamais ici) |
| Ably | signal temps réel des listes (ADR-011) | deux applications (production ; previews et local) ; `ABLY_API_KEY` dans Vercel ou `.env` (jamais ici) |
| Vercel | hébergement, previews, cron | projet Vercel ; `SHARE_TOKEN_KEY` (Production seulement, jamais ici) |
| Sentry | erreurs de production et de preview, alerte e-mail (projet région UE) | `SENTRY_DSN` dans Vercel (jamais ici) |
| Linear | suivi (équipe BeMyBrain, préfixe BRAIN) | — |

Les intégrations de données (banque, Strava, Apple Santé, Home Assistant…) sont décrites dans `docs/roadmap.md`.

## Environnements
- Région : Neon et Vercel à Francfort (ADR-005). Projet Neon `bemybrain` créé au socle.
- Local : `pnpm dev` + branche Neon de développement.
- Preview : une URL Vercel et une branche Neon par pull request. Tests et `/qa` se font ici.
- Production : branche git `main`, branche Neon `production`.
- Staging : pas créé ; prêt à brancher au moment du multi-comptes (ADR-005).
