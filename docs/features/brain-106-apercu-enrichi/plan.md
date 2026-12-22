# Plan — BRAIN-106 : prix, marque et catégorie depuis le lien

**Spec** : `spec.md` · **Branche** : `feat/brain-106-apercu-enrichi` · **Créé le** : 2026-12-14

Aucune dépendance ajoutée. Relecture : tâches `[security]` une par une (reviewer puis `security-auditor`) ; bloc 3 seul, bloc 7-8 ensemble.
Base de chaque relecture : commit d'avant la tâche (ou le bloc).

## Tâches
- [ ] **1. Migration 0017 : colonne `brand` de `wishlist_items`** [security]
  - Fichiers : `src/db/schema/lists.ts` (colonne `brand: text("brand")`, CHECK `wishlist_items_brand_check` : `brand is null or char_length(btrim(brand)) between 1 and 60`), `drizzle/0017_wishlist_brand.sql` (générée par `pnpm db:generate`, puis complétée à la main par `GRANT INSERT ("brand"), UPDATE ("brand") ON "wishlist_items" TO app_backend;`), `drizzle/meta/0017_snapshot.json`, `drizzle/meta/_journal.json`.
  - Test à écrire d'abord : `tests/db/migration-0017.test.ts` (modèle `migration-0016.test.ts`, connexion propriétaire en lecture du catalogue + connexion `app_backend`) — « la colonne existe, nullable ; le CHECK existe et refuse `''`, `'  '` et 61 caractères ; `app_backend` a INSERT et UPDATE sur `brand` (has_column_privilege) et n'a gagné aucun autre droit sur la table ; `app_guest` n'a aucun droit sur `brand` ».
  - Migration appliquée sur la base éphémère de la CI seulement : **jamais** `pnpm db:migrate:test` ni `pnpm db:migrate` sur `test` avant la fusion (gotcha et mémoire). En local, le test reste rouge sur `test` ; le dire dans le rapport. Vérifier le SQL en transaction annulée n'est pas permis non plus sur `test` : relecture du SQL seulement.
  - Fini quand : SQL relu (ADD COLUMN, CHECK, GRANT par colonne, rien d'autre), `pnpm typecheck` vert, test écrit.

- [ ] **2. Module wishlist : la marque se lit et s'écrit** [security]
  - Fichiers : `src/modules/wishlist/schemas.ts` (`BRAND_MAX = 60`, `cleanBrand` via `cleanText`, champ `brand` dans `ADD_FIELDS` / `UPDATE_FIELDS`, `null` efface en modification, chaîne vide en ajout = absente), `errors.ts` (`brand_too_long`), `mutations.ts` (INSERT SQL listant `brand`, UPDATE), `queries.ts` / `order.ts` (type `WishlistItem.brand: string | null`, sélection), `actions.ts` (zod `brand`, `.describe()` en dernier, après `.nullable().optional()`), `architecture.test.ts` (colonnes INSERT exactes : ajouter `brand`), `messages/fr.json` et `messages/en.json` (`wishlist.errors.brand_too_long`).
  - Tests à écrire d'abord : `schemas.test.ts` — « brand nettoyée, 60 ok, 61 → brand_too_long, contrôle → invalid_params, null efface en modification » ; `mutations.test.ts` — « addItem et updateItem écrivent et effacent brand » ; `isolation.test.ts` — « B ne lit ni ne modifie la marque d'un souhait de A » ; `actions.test.ts` — « le schéma zod de addItem / updateItem accepte brand et chaque champ porte une description ».
  - Tests de base : rouges en local tant que 0017 n'est pas sur `test` (attendu, à dire dans le rapport) ; prouvés par la CI éphémère.
  - Fini quand : tests unitaires verts, tests de base écrits, `pnpm lint` et `pnpm typecheck` verts.

- [ ] **3. Classement de catégorie : `classifyWishlistCategory`**
  - Fichiers : `src/modules/wishlist/classify.ts` (fonction pure, seul point d'entrée), `src/modules/wishlist/category-dictionary.ts` (mots-clés FR/EN par clé de `BASE_CATEGORY_KEYS.wishlist`, hors `other`), `src/modules/wishlist/category-reference-set.ts`.
  - Règles : spec « Catégorie ». Normalisation : minuscules, accents retirés (NFD + retrait des diacritiques), découpe en mots sur tout ce qui n'est pas lettre/chiffre (`\p{L}\p{N}`, drapeau `u`) ; recherche par expressions de 1 à 3 mots, la plus longue d'abord ; `category` d'abord (dernier segment d'un chemin `>`/`/`, puis le chemin entier), puis titre + marque. Entrées bornées (2000 caractères chacune).
  - Tests à écrire d'abord : `classify.test.ts` — exemples de la spec, `source` (`category` | `keywords` | `fallback`), accents/casse, entrée vide ou très longue sans erreur ; `category-dictionary.test.ts` — « chaque clé du dictionnaire est une clé de base wishlist, aucune entrée en double entre deux clés, entrées déjà normalisées, jeu de référence ≥ 90 % » (≥ 60 libellés réalistes) ; `classify.architecture.test.ts` — « seul classify.ts importe le dictionnaire ».
  - Fini quand : tests verts.

- [ ] **4. Aperçu : lecture du prix, de la marque et de l'indice de catégorie** [security]
  - Fichiers : `src/modules/wishlist/product-fields.ts` (fonctions pures : `pickProductOffersPrice`, `parsePreviewPrice` (chaîne ou nombre → centimes ou null, aucun flottant : nombre passé par `String()` puis même regex que la chaîne), `pickProductBrand`, `pickProductCategory`, `isMarketplaceHost`, `previewBrand` (cleanText, coupe 60 graphèmes)), `src/modules/wishlist/link-preview.ts` (exporter `ProductPick`/`jsonLdProduct` vers product-fields ou y brancher les picks ; `scanMeta` lit aussi `product:price:amount`, `product:price:currency`, `og:price:*` ; `LinkPreview` ok gagne `priceCents: number | null`, `brand: string | null`, `categoryHint: string | null`).
  - Bornes : rien de nouveau hors des bornes JSON-LD existantes (5 blocs, 100 000 car., 500 nœuds, profondeur 6) ; offres parcourues : 10 au plus ; chaînes lues ≤ 200 caractères avant nettoyage.
  - Tests à écrire d'abord : `product-fields.test.ts` — tous les cas prix/marque/places de marché des critères d'acceptation ; `link-preview.test.ts` (serveur local existant) — « page JSON-LD complète → priceCents, brand, categoryHint ; page meta seule → prix meta, marque og:site_name ; amazon (hôte simulé par deps) → pas de marque ».
  - Non-régression : `pnpm vitest run src/modules/wishlist/link-preview.test.ts` entièrement vert (tests BRAIN-121 compris).
  - Fini quand : tests verts, aucun test existant modifié sauf ajout des nouveaux champs dans les `toEqual` de résultats ok.

- [ ] **5. Aperçu : codes d'échec précis et en-têtes de navigateur** [security]
  - Fichiers : `src/modules/wishlist/link-preview.ts` (`PreviewFailure` gagne `refused`, `reset`, `unreachable`, `tls`, `bot_page` ; échec `blocked`/`status` porte `status: number` ; classement par `error.code` de l'erreur de `req`/`res` seulement, jamais le message ; détection `bot_page` sur la page lue : marqueurs fixes et aucun titre produit ; en-têtes : User-Agent Safari macOS, `Accept`, `Accept-Language: fr-BE,fr;q=0.9,en;q=0.8`, `Accept-Encoding: identity`, `Connection: close`), `src/app/(app)/lists/wishlist/actions.ts` (`previewOf` journalise `aperçu en échec : <code>` ou `<code> <statut>` ; statut entier 100-599 seulement).
  - Tests à écrire d'abord : `link-preview.test.ts` — « serveur fermé → refused ; socket détruite en cours de réponse → reset ; 403 → blocked + 403 ; 404 → status + 404 ; certificat non reconnu (pas de `ca`) → tls ; page captcha sans titre → bot_page ; page avec titre et le mot captcha → aperçu ok ; délai → timeout (existant) ; requête reçue avec User-Agent et Accept-Language de navigateur » ; `actions.test.ts` (ou test de `previewOf` existant) — « le journal contient le code et le statut, jamais l'URL ni l'hôte ».
  - Non-régression : tous les tests BRAIN-121 verts (lookup asynchrone, IPv4 d'abord, adresse suivante après échec, aucune `uncaughtException`).
  - Fini quand : tests verts, lint, typecheck.

- [ ] **6. Server Actions : l'aperçu rend prix, marque et catégorie ; l'ajout complète prix et marque** [security]
  - Fichiers : `src/app/(app)/lists/wishlist/actions.ts` (`PreviewLinkResult` ok : `title`, `imageUrl`, `priceCents`, `brand`, `categoryKey` (par `classifyWishlistCategory({ category: categoryHint, title, brand })`) ; `addWishlistItem(input, { fillFromPreview })` : prix vide → prix de l'aperçu (centimes passés en chaîne `"579.00"` au registre, qui revalide) ; marque vide → marque de l'aperçu ; catégorie jamais touchée).
  - Tests à écrire d'abord : test des actions (fichier existant des actions de l'écran wishlist, sinon `actions.test.ts` à côté, `fetchLinkPreview` mocké) — « previewLink rend les 5 champs ; addWishlistItem sans prix ni marque → registre appelé avec price et brand de l'aperçu ; avec prix/marque saisis → gardés ; aperçu en échec → ni prix ni marque ».
  - Fini quand : tests verts, `tests/lint/server-actions.test.ts` vert.

- [ ] **7. Formulaire et ligne : champ Marque, pré-remplissage**
  - Fichiers : `src/components/wishlist/WishlistForm.tsx` (champ `brand` sous le titre ; `WishlistCategoryOption` gagne `key: string | null` ; pré-remplissage selon la spec : titre/prix/marque si vides, catégorie si non touchée et « Autre » ; prix affiché par `priceInputValue(priceCents, locale)` ; payload `brand` ; option `fillFromPreview: false` passée à `addWishlistItem` quand l'aperçu du lien envoyé a abouti), l'endroit qui construit les options de catégorie (passer `key`), `WishlistItemMenu.tsx` (valeur initiale `brand`), `WishlistRow.tsx` (marque avant le prix), `messages/fr.json`, `messages/en.json` (`form.brandLabel`, `form.brandPlaceholder`).
  - Tests à écrire d'abord : `WishlistForm.test.tsx` — « aperçu simulé remplit titre, prix `579,00`, marque, catégorie Tech ; champs saisis non écrasés ; catégorie changée à la main non écrasée ; clé absente → Autre ; payload contient brand (vide omis en ajout, null en modification) » ; `WishlistRow.test.tsx` — « marque affichée si présente ».
  - Skill `nexxia-design` (curseurs du fichier), puis anti-slop ; mobile 390 px.
  - Fini quand : tests verts, lint, typecheck, parité i18n verte.

- [ ] **8. e2e : marque saisie à la main**
  - Fichiers : `e2e/listes-envies.spec.ts` (nouveau test dans le fichier existant : ajout avec marque, ligne qui l'affiche, modification qui l'efface ; nettoyage en `afterEach` comme les autres tests).
  - Fini quand : le test passe en local sur `next start` (`--project=desktop --project=mobile`). Si la base locale `dev` n'a pas 0017 (aucune migration avant fusion), le test est écrit et prouvé par la CI ; le dire.

## Avant la PR
- Suite complète une fois : `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm e2e` (rouges connus hors PR : BRAIN-52, `qa-screenshots/`, BRAIN-98, BRAIN-107 ; tests de base rouges en local tant que 0017 n'est pas sur `test`).
- PR « feat(wishlist): prix, marque et catégorie depuis le lien (BRAIN-106) », lien de la preview, collision 0017 avec #37 signalée. Aucune fusion.
- `/qa` sur la preview : scénarios de la spec, mesure Rolex et Amazon (journaux Vercel).

## Corrections QA

## Terminé
