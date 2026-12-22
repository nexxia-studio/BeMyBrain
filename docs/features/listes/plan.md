# Plan — Listes : Courses, Wishlist, Bucket List (BRAIN-9, BRAIN-10)

**Spec** : `spec.md` (validée le 2026-11-28) · **Branche** : `feat/listes` · **Créé le** : 2026-11-28 · **Statut** : PR A (#19), PR B (#21, tâches 18 et 35 ouvertes) et PR C (#25) fusionnées ; PR #27 (`fix/listes-e2e`) ouverte (2026-11-30)

<!-- Une tâche = 1–2 h max, un seul implementer, un seul commit. Si une tâche dépasse, découpe-la. -->
<!-- [security] = relue seule, puis security-auditor après le reviewer. Toute migration et toute fonction ou action qui écrit est [security]. -->

## Livraison en trois PR (spec, Q10)

- **PR A — tâches 1 à 17** : base commune + Courses sans partage. Aucune route publique. Branche `feat/listes` (la PR est ouverte sur accord d'Antoine, après la suite complète).
- **PR B — tâches 18 à 35** : partage par lien + temps réel. Branche `feat/listes-partage`, partie de `main` après la fusion de A. À relire attentivement et à fusionner seule : dépendances, rôle Postgres, secrets Vercel, règle de pare-feu. **Bloquée tant que les gestes d'Antoine de la tâche 18 ne sont pas faits** ; si c'est le cas, passer à la PR C sans rien changer.
- **PR C — tâches 36 à 49** : Wishlist + Bucket List. Branche `feat/listes-envies`, partie de `main`. Indépendante de B (permutation possible), sauf la tâche 48 qui complète le contrôle segmenté.
  Ordre : A → B → C, permutation B ↔ C permise.
  Numérotation des migrations : 0011 (A), 0012 et 0013 (B), 0014 et 0015 (B, fonctions invité et correctif), 0016 (C) ; si B et C se permutent, renuméroter par `pnpm db:generate` au moment de la seconde.

## Règles communes à toutes les tâches

- TDD : le test d'abord, rouge, puis le code (skill `test-driven-development`). Tests ciblés pendant une tâche (`pnpm vitest run <fichier>`, e2e du fichier concerné) ; suite complète (`pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm e2e`) une seule fois, avant chaque PR. `pnpm lint` est rouge à cause de `qa-screenshots/` (gotcha) : le supprimer avant, le dire dans le rapport.
- **Migrations** : additives et rétrocompatibles (l'ancien code tourne sur le nouveau schéma, `.claude/rules/neon.md`), générées par `pnpm db:generate` (fichier SQL écrit à la main avec `--custom` pour rôle et fonctions), jamais appliquées à la main. **Aucun `pnpm db:migrate:test` ni `pnpm db:migrate` avant la fusion de la PR qui porte la migration** (gotcha et décision d'Antoine) : la migration se prouve sur la base éphémère du job « Tests » de la CI. En local, les tests de base restent rouges jusqu'à la CI, et le rapport de la tâche le dit. Les tests purs (sans base) se jouent en local.
- RLS : `ENABLE ROW LEVEL SECURITY` dans la migration qui crée la table, une policy par verbe, GRANT par colonne, index sur chaque FK et sur `(workspace_id, …)`, ordre des migrations tables → fonctions → policies (gotchas). Test d'isolation à deux workspaces par module, helpers dans `tests/factories/`.
- Argent en entiers `_cents`, enums en `CHECK`, `workspaceId` toujours issu de la session, jamais d'un paramètre.
- Aucune lecture ni écriture de base hors des fonctions de `src/modules/<module>/` ; lectures dans `queries.ts` (ADR-004) ; actions déclarées par `defineAction` (ADR-009).
- Aucun texte en dur : tout passe par `messages/{fr,en}.json` (ADR-007) ; les tests `tests/i18n/` doivent rester verts. Mobile d'abord (390 px), zones tactiles ≥ 44 px (ADR-008).
- **Nouvelle dépendance** seulement aux tâches 26 (QR) et 30 (Ably), avec la justification écrite dans le commit et dans la tâche : version publiée depuis plus de 14 jours, **jamais d'exclusion `minimumReleaseAgeExclude`** (gotcha), build scripts déclarés dans `allowBuilds` si besoin, taille mesurée, chargement différé vérifié par `pnpm test:build`. Aucune autre dépendance (pas d'analyseur HTML : balises `<meta>` lues dans le début de la page).
- Aucun secret affiché : sorties de commandes qui touchent une base masquées par `sed`, jamais d'URL de connexion, d'hôte `ep-`, de mot de passe, de clé ou de jeton dans une sortie, un commit, un test ou la mémoire (gotchas, `no-secret-output`). Variables d'environnement par nom seulement.
- Commits de chemins précis (`git add -- <fichiers>` puis `git commit -- <fichiers>`), jamais `git commit -a` ; crochets de pathspec : `':(literal)…'`. Messages en français. Push libre sur la branche ; `main` et PR sur accord.
- Processus d'arrière-plan fermés en fin de tâche (attendre par PID, jamais `pgrep -f`). e2e : `--workers=1`, `--project=desktop --project=mobile` puis `--project=langue --no-deps`, serveur `next start` sur port libre, jamais de build pendant un dev actif.
- Relecture **par bloc** de tâches, **une par une** pour les `[security]` et celles qui portent une migration. Une faille se corrige dans la tâche ; un durcissement va en ticket.
- Clavier iOS, glisser, CSP, `cn` et autres pièges d'UI : relire `docs/gotchas.md` avant chaque tâche d'écran ; l'iPhone juge (la jsdom et Playwright ne voient ni le clavier ni le toucher).

## Gestes d'Antoine (hors code, à faire avant la tâche indiquée)

- **Avant la tâche 18 (PR B)** :
  1. Créer le compte Ably et **deux applications** : une pour la production, une pour les previews et le local ; créer une clé d'API serveur par application ; les ranger dans 1Password ; poser la clé de l'application « production » dans Vercel en **Production seulement**, celle de l'application « previews et local » en **Preview seulement** (et dans `.env` pour le local), toutes deux sous `ABLY_API_KEY`, sensible. Jamais dans un fichier du dépôt.
  2. **Créer `SHARE_TOKEN_KEY`** (jamais affichée) :
     - Terminal : `openssl rand -base64 32 | tr -d '\n' | pbcopy` → la clé (32 octets en base64, 44 caractères, sans retour à la ligne) est dans le presse-papiers, rien n'est imprimé.
     - 1Password : nouvel élément « BeMyBrain — SHARE_TOKEN_KEY (production) », coller dans le champ mot de passe.
     - Vercel → projet `bemybrain` → Settings → Environment Variables → Add : nom `SHARE_TOKEN_KEY`, valeur collée sans retour à la ligne final (le contrôle est strict : un retour à la ligne rend la clé inutilisable et la feuille affiche « régénérer pour l'afficher ici »), environnement **Production seulement** (décocher Preview et Development), **Sensitive** activé → Save.
     - Vider le presse-papiers : `pbcopy < /dev/null`.
     - Vérifier par `vercel env ls production` (nom seulement) ; ne jamais lancer `vercel env pull`. Aucune clé dans les previews ni dans la CI : voulu (spec).
     - Local (base `dev`) : clé jetable, sans l'afficher : `printf 'SHARE_TOKEN_KEY=%s\n' "$(openssl rand -base64 32 | tr -d '\n')" >> .env`.
     - Perdue ou changée : les liens existants deviennent illisibles, la feuille « Partager » affiche « Lien actif — régénérer pour l'afficher ici » ; rien ne casse.
  3. **Mot de passe d'`app_guest` en production** (après la fusion de la PR B ; aucune valeur n'est écrite ici ni affichée) :
     - La CI applique 0013 en production : le rôle `app_guest` est créé **sans mot de passe**.
     - Actions → « Poser le mot de passe app_guest » → Run workflow sur `main` : mot de passe aléatoire, `DATABASE_GUEST_URL` (Production, Sensitive) et redéploiement, sans geste manuel (Neon refuse le reset d'un rôle `no_login` et un mot de passe déjà haché ; `docs/runbooks/partage-liste.md`).
     - Vercel → Settings → Environment Variables → `DATABASE_GUEST_URL`, **Production seulement**, **Sensitive**. Jamais `vercel env pull`.
     - Redéployer après la pose (« Re-run failed jobs » ne suffit pas : la variable est lue au démarrage du déploiement). Tant qu'elle manque, seule la page invitée renvoie sa page d'erreur neutre ; le reste de l'app n'est pas touché.
     - Previews et branches `ci/` : rien à faire, la CI pose le mot de passe (tâche 22).
- **À la tâche 35** : règle de pare-feu Vercel sur les POST de `/l/*` (forme de `limite-connexion`, groupes ET/OU : gotcha), à régler au tableau de bord ; en formule gratuite la réponse est 403. Les demandes de jeton Ably invité partagent la table `MAX_TRACKED` du rate-limit (`src/app/l/[token]/rate-limit.ts`) avec les cochages : à surveiller sous charge.

## Blocs de relecture

- **PR A** : bloc A1 = tâches 1 à 4 (pur, sans base) ; tâches 5, 6, 7, 8, 9, 10 une par une `[security]` ; bloc A2 = tâches 11 à 16 (écrans) ; tâche 17 avec A2. `/impeccable critique` avant la PR.
- **PR B** : tâches 19 à 25, 27 à 30 une par une `[security]` ; bloc B1 = tâches 26, 31 à 34 ; tâche 35 avec B1.
- **PR C** : tâches 36 à 44 une par une `[security]` ; bloc C1 = tâches 45 à 48 ; tâche 49 avec C1. `/impeccable critique` avant la PR.
- `security-auditor` après le reviewer de chaque `[security]`. Pas d'audit de clôture.

---

# PR A — Base commune et Courses

## Tâches

- [ ] **1. Rayons : clés, ordre par défaut, libellés**
  - Fichiers : `src/modules/shopping/aisles.ts` (11 clés stables + `other`, ordre par défaut de la spec Q1), `messages/fr.json`, `messages/en.json` (`shopping.aisles.<clé>`)
  - Test à écrire d'abord : `src/modules/shopping/aisles.test.ts` — « l'ordre par défaut contient chaque clé une fois, « other » en dernier », « chaque clé a un libellé FR et EN non vide »
  - Fini quand : clés exportées comme tuple typé (`AISLE_KEYS`), `tests/i18n` vert
- [ ] **2. Normalisation d'un libellé**
  - Fichiers : `src/modules/shopping/normalize.ts`
  - Test à écrire d'abord : `normalize.test.ts` — casse, accents, ponctuation, espaces, quantités en tête et en queue (`2 lait`, `lait x2`, `500 g farine`, `1,5 l eau`, `3x yaourts`), pluriels simples (`pommes`, `choux`, `oeufs`), libellé affiché inchangé ; renvoie aussi les formes à essayer (avec et sans `s`/`x` final)
  - Fini quand : fonction pure, sans dépendance, tests verts
- [ ] **3. Dictionnaire FR/EN et jeu de référence**
  - Fichiers : `src/modules/shopping/aisles/dictionary.ts` (mots-clés par rayon, FR et EN, synonymes et abréviations : `deo`, `pq`, `yaourt`/`yogourt`/`yoghourt`, `sopalin`, expressions de plusieurs mots), `src/modules/shopping/aisles/reference-set.ts` (≥ 150 articles courants FR et EN avec rayon attendu, ambiguïtés commentées)
  - Test à écrire d'abord : `dictionary.test.ts` — « aucune clé de dictionnaire n'est en double entre deux rayons sans choix documenté », « toutes les entrées sont déjà normalisées », « chaque entrée du jeu de référence existe à un rayon valide »
  - Fini quand : dictionnaire versionné dans le code, jeu de référence rédigé, tests verts
- [ ] **4. `classifyAisle` : l'unique point d'entrée**
  - Fichiers : `src/modules/shopping/classify.ts` (`classifyAisle(label, { overrides }) → { aisle, source: "override" | "dictionary" | "fallback" }`)
  - Test à écrire d'abord : `classify.test.ts` — « correction mémorisée > dictionnaire > Divers » (un test par ordre), « ≥ 95 % du jeu de référence classé comme attendu », cas d'acceptation (pomme, déo, déodorant, yaourt/yogourt/yoghourt, PQ → Entretien et maison, bidule → Divers), recherche de l'expression la plus longue d'abord ; `classify.architecture.test.ts` — « aucun fichier de `src/` hors `classify.ts` et `mutations.ts` (déplacement manuel) n'écrit `aisle_key` ni n'importe le dictionnaire »
  - Fini quand : fonction pure, `source` renseigné, test d'architecture vert (le branchement futur de l'IA tient dans cette fonction)
- [ ] **5. Migration 0011 : listes, articles, corrections, ordre des rayons** [security]
  - Fichiers : `src/db/schema/shopping.ts`, `src/db/schema/index.ts`, `drizzle/0011_*.sql` (générée par `pnpm db:generate`), GRANT par colonne, `tests/factories/shopping.ts`
  - Test à écrire d'abord : `tests/db/isolation-shopping.test.ts` (connexion `app_backend`, claims posés à la main) — « l'utilisateur du workspace B ne lit ni n'écrit rien chez A » pour `shopping_lists`, `shopping_items`, `shopping_aisle_overrides`, `shopping_aisle_order` ; « un second utilisateur du même workspace ne lit ni n'écrit les corrections ni l'ordre des rayons du premier » ; « le CHECK refuse une clé de rayon inconnue, un libellé de plus de 80 caractères, un ordre de plus de 12 rayons » ; « `channel_id` et `rev` ont leurs défauts » ; `tests/db/migration-0011.test.ts` — « le CHECK des rayons correspond exactement à `AISLE_KEYS` » (comparer au catalogue, pas au fichier : gotcha CHECK)
  - Fini quand : RLS activée dans la migration, une policy par verbe (policies par utilisateur : membre ET `user_id = app.current_user_id()`), migration rétrocompatible, tests verts **sur la base éphémère de la CI** (non appliquée sur `test`)
- [ ] **6. Lire la liste, ajouter un article** [security]
  - Fichiers : `src/modules/shopping/queries.ts` (`getShoppingList`, articles groupés par rayon, ordre des rayons de l'utilisateur, cochés en bas triés par `checked_at`), `src/modules/shopping/mutations.ts` (`ensureList`, `addItem` : normalise, classe via `classifyAisle` avec les corrections de l'utilisateur, incrémente `rev` dans la transaction, verrou consultatif par liste avant de compter, 300 articles et 80 caractères maximum)
  - Test à écrire d'abord : `queries.test.ts`, `mutations.test.ts`, `isolation.test.ts` (deux workspaces, lecture et écriture croisées refusées) — « ajouter « pomme » la range dans Fruits et légumes », « la 301ᵉ ajout est refusé », « un libellé de 81 caractères est refusé », « `rev` augmente d'un par écriture », « deux ajouts simultanés à 299 articles ne dépassent pas 300 »
  - Fini quand : tests verts ; fonctions prennent `workspaceId` puis la transaction ; aucun `limit(1)` d'appartenance
- [ ] **7. Cocher, décocher, renommer, supprimer, vider les cochés** [security]
  - Fichiers : `src/modules/shopping/mutations.ts`
  - Test à écrire d'abord : `mutations-items.test.ts`, `isolation.test.ts` — « un article coché passe en bas de son rayon, décoché il remonte », « vider supprime les cochés et eux seuls », « renommer reclasse seulement si le rayon n'a pas été choisi à la main (`aisle_pinned`) », « chaque écriture incrémente `rev` », « un article d'un autre workspace ne se coche, renomme ni supprime pas »
  - Fini quand : tests verts, un test par comportement
- [ ] **8. Correction mémorisée et ordre des rayons** [security]
  - Fichiers : `src/modules/shopping/mutations.ts` (`moveItemToAisle` : met `aisle_key` + `aisle_pinned`, enregistre la correction par (workspace, utilisateur, libellé normalisé complet) ; `setAisleOrder` : permutation valide des clés, mémorisée par utilisateur), `src/modules/shopping/queries.ts` (`getAisleOverrides`, `getAisleOrder`)
  - Test à écrire d'abord : `mutations-aisles.test.ts`, `isolation.test.ts` — « un article déplacé revient dans ce rayon à l'ajout suivant du même libellé, pour cet utilisateur seulement (deux utilisateurs) », « un ordre qui n'est pas une permutation des rayons est refusé », « l'ordre de l'un n'est pas lisible ni modifiable par l'autre »
  - Fini quand : tests verts, `classifyAisle` reste le seul décideur (test d'architecture de la tâche 4 vert)
- [ ] **9. Actions du registre `shopping.*`** [security]
  - Fichiers : `src/modules/shopping/actions.ts`, `src/modules/shopping/schemas.ts`, `src/modules/actions/registry.ts`, `messages/{fr,en}.json` (descriptions)
  - Test à écrire d'abord : `src/modules/shopping/actions.test.ts`, extension de `src/modules/actions/registry.test.ts` et `isolation.test.ts` — « chaque action refuse un `ctx` incomplet et des paramètres hors schéma », « le canal `assistant` ne contient que `shopping.listItems`, `shopping.addItem`, `shopping.checkItem` (liste blanche) », « chaque action a une description FR et EN », « isolation entre workspaces par action »
  - Fini quand : actions `listItems` (read), `addItem`, `checkItem`, `uncheckItem`, `renameItem`, `removeItem`, `clearChecked`, `moveItemToAisle`, `setAisleOrder` déclarées, `toToolDefinitions` les expose, tests verts
- [ ] **10. Server Actions web des Courses** [security]
  - Fichiers : `src/app/(app)/lists/shopping/actions.ts` (modèle de `src/app/(app)/tasks/actions.ts` et `web-action.ts`), `src/lib/settle-action.ts` côté client (aucun `catch {}` nu)
  - Test à écrire d'abord : `actions.test.ts` — « refuse sans session et renvoie vers `/login` », « le `workspaceId` vient de la session », « une erreur de validation renvoie un message, pas une exception », `unstable_rethrow` en tête de chaque `catch`
  - Fini quand : une Server Action par écriture d'écran, toutes passent par le registre, tests verts
- [ ] **11. Onglet « Listes », route `/lists`, états de chargement et d'erreur**
  - Fichiers : `src/components/shell/nav-items.ts`, `src/app/(app)/lists/layout.tsx`, `src/app/(app)/lists/page.tsx` (redirige vers `/lists/shopping`), `src/app/(app)/lists/shopping/loading.tsx`, `error.tsx` (`retry()`, pas `reset`), `messages/{fr,en}.json`
  - Test à écrire d'abord : `nav-items.test.ts` — « l'onglet Listes est présent côté Privé et absent côté Pro » ; `loading.test.tsx` (modèle de `dashboard/loading.test.tsx`, givre) ; `error.test.tsx`
  - Fini quand : onglet visible côté Privé seulement, la page `/lists` atteinte côté Pro ne montre aucune donnée d'une autre liste (garde du côté actif comme le kanban : relire comment `side` est lu dans `src/app/(app)/tasks`)
- [ ] **12. Écran Courses : lecture par rayon, cocher d'un tap**
  - Fichiers : `src/app/(app)/lists/shopping/page.tsx`, `src/components/shopping/ShoppingList.tsx`, `AisleSection.tsx`, `ShoppingItemRow.tsx`
  - Test à écrire d'abord : `ShoppingList.test.tsx` — « les rayons vides ne sont pas affichés, dans l'ordre de l'utilisateur », « un tap coche (barré, grisé) et l'article descend en bas du rayon, vérifié avant tout `await` (gotcha `useOptimistic`) », « l'échec rend l'article à son état et affiche « pas enregistré, réessayer » » ; état vide
  - Fini quand : mise à jour optimiste du cochage, zone tactile ≥ 44 px, charte DESIGN.md (verre, texte lisible sur verre), tests verts
- [ ] **13. Champ d'ajout rapide enchaînable**
  - Fichiers : `src/components/shopping/QuickAddField.tsx`
  - Test à écrire d'abord : `QuickAddField.test.tsx` — « Entrée ajoute l'article, vide le champ et garde le focus », « un champ vide est ignoré », « 80 caractères maximum », « le champ n'est ni remonté ni remplacé pendant l'ajout » ; `e2e/listes-courses.spec.ts` (ajout enchaîné de quatre articles)
  - Fini quand : police ≥ 16 px (zoom iOS), focus conservé de façon synchrone dans le geste, **vérifié par Antoine sur un iPhone** (gotchas clavier iOS ; le rapport dit ce qui n'est vu que sur appareil)
- [ ] **14. Ordre des rayons au glisser**
  - Fichiers : `src/components/shopping/AisleSortable.tsx` (seul fichier de l'écran qui importe `@dnd-kit/*`), règle `eslint.config.mjs` (étendre l'exception de `@dnd-kit` à ce fichier), poignée ou appui long (250 ms) comme `SortableBoard`
  - Test à écrire d'abord : `AisleSortable.test.tsx` — « l'ordre change et est enregistré par `setAisleOrder` », « l'échec rend l'ordre d'avant avec message », « aucun aimant de défilement pendant un glisser » (gotcha) ; `e2e/listes-courses.spec.ts` — scénario 3
  - Fini quand : ordre gardé après rechargement, aucun composant d'animation dans une ligne déplaçable (gotcha), tests verts
- [ ] **15. Menu de ligne et « Vider les cochés »**
  - Fichiers : `src/components/shopping/ItemMenu.tsx` (Changer de rayon, Renommer, Supprimer avec « Annuler » 5 s), `src/components/shopping/ClearCheckedButton.tsx` (confirmation), `src/components/shopping/MoveAisleSheet.tsx`
  - Test à écrire d'abord : `ItemMenu.test.tsx`, `ClearCheckedButton.test.tsx` — « le bouton n'existe que s'il y a des cochés », « la confirmation précède la suppression », « Annuler rend l'article dans les 5 s » ; placement des popups simulé (`vi.mock` du `Positioner`, gotcha) ; `e2e/listes-courses.spec.ts` — scénario 2
  - Fini quand : changer de rayon mémorise la correction (scénario 2 vert), suppression sans corbeille, tests verts
- [ ] **16. Tuile Courses du tableau de bord**
  - Fichiers : `src/modules/dashboard/tiles.ts` (la tuile placeholder `shopping` devient « Courses » ; titre dans `messages/{fr,en}.json`), `src/components/bento/ShoppingTile.tsx`, lecture par `src/modules/shopping/queries.ts` (`getShoppingSummary`)
  - Test à écrire d'abord : `ShoppingTile.test.tsx` — « affiche le nombre d'articles à acheter et les premiers », « tuile vide propre », « n'apparaît pas côté Pro » ; `tests/i18n` ; test d'isolation de `getShoppingSummary`
  - Fini quand : un tap ouvre `/lists/shopping`, tuile conforme au catalogue existant, tests verts
- [ ] **17. e2e des Courses, passage iPhone, docs**
  - Fichiers : `e2e/listes-courses.spec.ts` (scénarios 1, 2, 3, 11 pour la partie Courses, 12), `docs/architecture.md` (ligne `src/modules/lists` → trois modules `shopping`, `wishlist`, `bucket`, `categories` ; la table de catégories commune a son propre petit module)
  - Test à écrire d'abord : le fichier e2e lui-même (sélecteurs par rôle ou `data-testid`, `test.use({ locale: "fr-FR" })`)
  - Fini quand : e2e vert (`--workers=1`), suite complète verte avant la PR, `/impeccable critique` passé, essai iPhone d'Antoine fait

---

# PR B — Partage par lien et temps réel

## Reprises des audits de la PR A (à traiter dans la PR B)

- **Plafond de 300 articles** : il n'est qu'applicatif (`addItem`). Toute écriture invitée (`guest.add_item`, tâche 28) doit prendre le même verrou consultatif (`shopping.list:<id en minuscules>` via `hashtextextended(…, 0)`) avant de compter ; idéalement une fonction SQL unique `app.shopping_list_lock_key(uuid)` utilisée par l'app et l'invité, ou un trigger BEFORE INSERT. Test de concurrence app + invité ensemble.
- **`channel_id`** : Révoquer et Régénérer le changent (spec) mais `app_backend` n'a aucun UPDATE sur cette colonne (0011) : soit `GRANT UPDATE (channel_id)` avec valeur posée par la base (`gen_random_uuid()`), soit fonction `SECURITY DEFINER` qui vérifie l'appartenance. Rien pour `app_guest` de plus.
- **Ordre des rayons et `rev`** : `setAisleOrder` ne fait pas avancer `rev` (préférence personnelle). La spec (l.61) dit que `guest.read_list` renvoie l'ordre du propriétaire : décider en PR B soit d'avancer `rev` (sous `lockList`) quand un lien est actif, soit d'assumer le décalage jusqu'à la prochaine écriture.
  Décision (2026-11-28) : l'ordre exposé à l'invité est celui du créateur du lien et `setAisleOrder` n'avance PAS `rev` ; le décalage jusqu'à la prochaine écriture est assumé (commentaire de `drizzle/0013`).
- **Plafond de corrections (500 par utilisateur, applicatif)** : au plafond, l'article change de rayon (épinglé) sans mémoriser de correction ; aucune policy DELETE sur `shopping_aisle_overrides` (0011), donc pas de ménage possible : à reprendre si l'usage s'en approche.
- **Limite de débit** : cocher un article déjà coché fait avancer `rev` ; prévoir une limite de débit sur les Server Actions et fonctions invité de la PR B (relectures forcées via Ably).
- **Injection par libellé (assistant, avant tout branchement du canal)** : `shopping.listItems` renvoie des libellés que l'invité (PR B), puis l'aperçu d'une page externe (PR C) peuvent écrire. Pour la spec de l'assistant : présenter ces textes au modèle comme données délimitées, signaler `addedByGuest`, exiger une confirmation pour toute écriture hors `shopping.*` décidée dans un tour qui a lu `listItems`. Ticket : BRAIN-94.
- **Canal assistant** : `shopping.addItem` prend `workspaceId` dans `ctx`, jamais dans `params` (tâche 9).

## Tâches

- [ ] **18. Gestes d'Antoine (voir « Gestes d'Antoine »)** — compte Ably et deux applications (production ; previews et local), une `ABLY_API_KEY` par environnement Vercel, `SHARE_TOKEN_KEY` en production, autorisation de `DATABASE_GUEST_URL`
  - Fini quand : Antoine confirme les trois gestes ; aucune valeur n'a été affichée ni écrite dans le dépôt
- [x] **19. Migration 0012 : table des liens de partage** [security]
  - Fichiers : `src/db/schema/shopping.ts`, `drizzle/0012_*.sql`, GRANT par colonne : `token_hash` jamais lisible par l'application ; `token_ciphertext` lisible par la seule lecture du propriétaire
  - Test à écrire d'abord : `tests/db/isolation-share-links.test.ts` — « le workspace B ne lit ni n'écrit les liens de A », « un second lien actif pour la même liste est refusé (index unique partiel) », « `app_backend` ne peut pas lire `token_hash` », « `token_hash` est unique »
  - Fini quand : RLS et une policy par verbe dans la migration, rétrocompatible, tests verts sur la base éphémère de la CI
- [x] **20. Migration 0013 : rôle `app_guest`, schéma `guest`, lectures** [security]
  - Fichiers : `drizzle/0013_*.sql` (écrite à la main, `--custom`) : `CREATE ROLE app_guest LOGIN NOBYPASSRLS` sans mot de passe dans le SQL ; `guest.read_list(token_hash)`, `guest.read_overrides(token_hash)` en `SECURITY DEFINER`, `search_path` vide, noms qualifiés, erreur uniforme pour lien inconnu ou révoqué ; `REVOKE ALL … FROM PUBLIC`, `GRANT EXECUTE` à `app_guest` seulement ; ordre tables → fonctions → policies ; vérifier `proowner` et poser le GRANT explicite (gotchas)
  - Test à écrire d'abord : `tests/db/guest-read.test.ts` (connexion `app_guest`) — « tout SELECT, INSERT, UPDATE, DELETE direct sur une table est refusé », « `read_list` ne renvoie que la liste du lien (deux listes, deux workspaces) », « même erreur pour un jeton inconnu et un jeton révoqué », « aucune fonction ne renvoie `token_ciphertext` »
  - Fini quand : rôle sans aucun droit de table, deux fonctions accordées, tests verts sur la base éphémère
- [x] **21. Fonctions invité (livrée dans 0014, `88fd5f8`, pas dans une 0013b) qui écrivent : ajouter et cocher** [security]
  - Fichiers : `drizzle/0013_*.sql` (même migration non appliquée, ou 0013 puis suite si déjà appliquée sur une base de preview : alors une migration 0013b additive) : `guest.add_item(token_hash, label, aisle_key)` (80 caractères, 300 articles, 30 ajouts invités par minute et par lien, `added_by_guest`, incrémente `rev`), `guest.set_checked(token_hash, item_id, checked)` (l'article doit appartenir à la liste du lien)
  - Test à écrire d'abord : `tests/db/guest-write.test.ts` — « l'invité ajoute et coche », « le 31ᵉ ajout en 60 s est refusé », « 81 caractères refusés », « le 301ᵉ article est refusé », « un `item_id` d'une autre liste est refusé », « aucun droit de suppression, renommage ni vidage n'est accordé à `app_guest` (liste exacte des fonctions accordées) », « un jeton révoqué n'écrit plus »
  - Fini quand : tests verts sur la base éphémère ; les workspace_id et list_id viennent du lien, jamais des paramètres
  - Mêmes règles que 0013 : `search_path = pg_catalog, pg_temp`, types qualifiés (`pg_catalog.uuid`…), écriture via `app.guest_link` dans la même instruction, `workspace_id` et `list_id` du lien, `item_id` vérifié contre ce couple
- [x] **22. CI : mot de passe `app_guest` et `DATABASE_GUEST_URL`** [security]
  - Mécanisme retenu : sur les branches `ci/`, le mot de passe d'`app_guest` est posé par `scripts/ci/guest-password.mjs` (`ALTER ROLE` avec l'URL propriétaire, après la migration, parce que `NEON_API_KEY` doit rester avant l'install) ; sur les previews, par `neon-branch.mjs --guest-env`.
  - Fichiers : `scripts/ci/neon-branch.mjs` (pose le mot de passe d'`app_guest` par ALTER ROLE en SQL sur HTTP sur chaque branche `preview/` ; `ci/` passe par `guest-password.mjs` ; l'API Neon refuse reset_password pour ce rôle sans mot de passe, HTTP 422 ; masque les valeurs `::add-mask::`), `scripts/ci/vercel-preview-env.mjs` (pose `DATABASE_GUEST_URL` sur la preview), `scripts/ci/workflows.test.ts`, `.github/workflows/*` si besoin
  - Test à écrire d'abord : tests des scripts existants étendus — « le mot de passe d'`app_guest` est masqué avant d'être écrit », « `DATABASE_GUEST_URL` n'est jamais écrite en clair dans un journal », « aucun secret nouveau en `vars.*` » (verrou de `workflows.test.ts`)
  - Fini quand : **commencer par lire comment `app_backend` reçoit son mot de passe en production et en preview** et reproduire le mécanisme ; si la production exige un geste d'Antoine (mot de passe d'un rôle créé par migration), s'arrêter et le décrire sans afficher de valeur ; tests verts
- [x] **23. Pool invité et frontière eslint** [security]
  - Fichiers : `src/db/guest-db.ts` (unique accès à `DATABASE_GUEST_URL`, ne sait appeler que les fonctions `guest.*`), `src/env.ts`, `eslint.config.mjs` (`privilegedDbImports` étendue : seuls les fichiers de la page invitée l'importent), `tests/factories/` (helper de test)
  - Test à écrire d'abord : `src/db/guest-db.test.ts` — « l'ouverture sans `DATABASE_GUEST_URL` échoue avec un message sans valeur », « le pool a un écouteur d'erreur permanent (gotcha `createPool`) », test eslint de frontière
  - Fini quand : `createPool` reste le seul point qui crée un pool, aucun import du pool invité hors de la page invitée, tests verts
- [x] **24. Chiffrement du jeton de partage** [security]
  - Fichiers : `src/modules/shopping/share-token-crypto.ts` (`encryptToken`, `decryptToken`, lecture de `SHARE_TOKEN_KEY`, AES-256-GCM, IV 12 octets aléatoire, tag vérifié, AAD = identifiant du lien, format `v1.<base64url>`), `src/env.ts` (variable optionnelle)
  - Test à écrire d'abord : `share-token-crypto.test.ts` (clé fabriquée en mémoire, `// @vitest-environment node`, gotcha jose) — « deux chiffrements du même jeton diffèrent », « un octet altéré (IV, chiffré, tag) est refusé sans texte partiel », « un chiffré d'un autre lien est refusé (AAD) », « préfixe inconnu refusé », « clé absente, de longueur ≠ 32 octets ou erronée → résultat « indisponible », jamais d'exception brute ni de valeur dans le message »
  - Fini quand : aucune dépendance, aucune valeur de clé ni de jeton dans un message d'erreur, tests verts
- [x] **25. Mutations du lien : créer, régénérer, révoquer, lire l'état, réafficher** [security]
  - Fichiers : `src/modules/shopping/share.ts` (jeton 32 octets CSPRNG en base64url, sha256 hex, chiffrement si la clé existe, `channel_id` régénéré à chaque régénération et révocation, un seul lien actif), `src/modules/shopping/queries.ts` (`getShareStatus`, `revealShareLink` : seule lecture de `token_ciphertext`)
  - Test à écrire d'abord : `share.test.ts`, `isolation.test.ts` — « ni `token_hash` ni `token_ciphertext` ne contiennent le jeton clair », « régénérer révoque l'ancien et change `channel_id` », « révoquer change `channel_id` », « sans clé, le lien neuf est renvoyé une fois et `token_ciphertext` reste NULL », « un autre workspace ne peut ni lire ni révoquer le lien », « `getShareStatus` n'expose ni jeton ni hachage »
  - Fini quand : tests verts sur la base éphémère
  - Note sécurité : la révocation prend `lockList` avant de poser `revoked_at` (les fonctions invitées prennent le même verrou, `app.shopping_list_lock_key`).
- [x] **26. QR code local**
  - Fichiers : `package.json`, `pnpm-lock.yaml`, `src/modules/shopping/share-qr.ts` (SVG côté serveur, rendu en URL `data:`)
  - Test à écrire d'abord : `share-qr.test.ts` — « le SVG encode exactement l'URL donnée (relecture de la matrice par la bibliothèque), correction d'erreur au moins M », « aucune requête réseau sortante (requêtes interceptées) » ; `tests/build` — « la bibliothèque n'est pas dans un morceau client »
  - **Justification (faite)** : `uqr` 0.1.3, épinglée sans `^`, publiée le 2026-04-03 (> 14 jours), licence MIT, mainteneurs pi0 et antfu (UnJS), **0 dépendance**, 79 Ko décompressée (`dist/` ; `index.mjs` 27 Ko), sortie SVG native (`renderSVG`) et matrice (`encode`) qui sert à relire le code en test. Aucun `minimumReleaseAgeExclude`, aucun build script, `pnpm-workspace.yaml` inchangé. Écartées : `qrcode-generator` 2.0.4 (556 Ko, API plus lourde, un seul mainteneur), `qr` 0.7.2 (539 Ko, double licence, publiée le 2026-09-28), `qrcode-svg` 1.1.0 (249 Ko, dernière publication 2022), `qrcode` 1.5.4 (3 dépendances : pngjs, yargs, dijkstrajs).
  - Rendu : URL `data:image/svg+xml` dans un `<img>` ; `img-src` de la CSP admet déjà `data:` (rien à élargir). Module `server-only`, verrou `tests/build/share-qr-bundle.test.ts`. Limite : l'essai de scan reste à la tâche 33.
  - Fini quand : **justification** dans le commit : bibliothèque choisie parmi les candidates à sortie SVG et sans dépendance transitive (à comparer à l'exécution : taille, nombre de dépendances, date de publication > 14 jours, mainteneurs), version épinglée sans `^`, aucun `minimumReleaseAgeExclude` ; essai de scan sur iPhone par Antoine à la tâche 33
- [x] **27. Actions du registre pour le partage** [security]
  - Fichiers : `src/modules/shopping/actions.ts`, `src/modules/actions/registry.ts`
  - Test à écrire d'abord : `actions-share.test.ts`, `registry.test.ts` — « `createShareLink`, `regenerateShareLink`, `revokeShareLink`, `getShareStatus`, `revealShareLink` sont `web` seulement, **jamais `assistant`**, même `revealShareLink` en lecture (exception testée) », « la liste des actions `assistant` reste exactement celle de la spec », « `revealShareLink` exige session et appartenance », « les actions de l'invité ne sont pas au registre »
  - Fini quand : tests verts, `toToolDefinitions` n'expose aucune action de partage
- [x] **28. Page invitée `/l/[token]` : route publique, en-têtes, Server Actions invité** [security]
  - Fichiers : `src/lib/auth/routes.ts` (`PUBLIC_ROUTES`), `src/proxy.ts`, `src/lib/security-headers.ts`, `src/app/l/[token]/page.tsx`, `src/app/l/[token]/actions.ts` (lire, ajouter, cocher : classement par `classifyAisle` avec les corrections du propriétaire lues par `guest.read_overrides` côté serveur seulement), `src/app/l/[token]/not-found.tsx`
  - Note : `guest.add_item` peut échouer en `55P03` (`lock_timeout` de 2 s). La Server Action invitée traduit ce code en un message fixe « réessaie », sans relayer l'erreur ni sa valeur.
  - Exigence (Antoine, tâche 23) : la production tourne sans `DATABASE_GUEST_URL` quelques minutes après la fusion. Toute erreur `GuestDbError` de `kind` `unavailable` (variable absente, base injoignable) est transformée par la page et ses Server Actions en la page d'erreur neutre, sans valeur ; le reste de l'app n'en est pas affecté. Test : « sans `DATABASE_GUEST_URL`, `/l/<jeton>` rend la page d'erreur neutre, jamais une 500 ni un message qui cite la variable ».
  - Note sécurité : la Server Action invitée DOIT appeler `cleanLabel` avant `guest.add_item` (la base tolère U+200D, ZWJ entre pictogrammes, que seul le serveur sait vérifier ; le reste de la catégorie Cf est refusé en GL005).
  - Test à écrire d'abord : `page.test.tsx`, `actions.test.ts`, `tests/security/guest-page-headers.test.ts` — « `noindex` en en-tête et en balise », « `Referrer-Policy: no-referrer` », « `Cache-Control: no-store` », « CSP de la route sans `unsafe-inline` et sans `https:` en `img-src` », « jeton invalide, inconnu ou révoqué : même page, même statut 404 », « aucune ressource externe », « la page ne contient aucune donnée hors de la liste du lien », « aucune action de suppression, renommage ou vidage n'existe »
  - Fini quand : tests verts ; `unstable_rethrow` en tête des `catch` ; langue par `Accept-Language`
  - Note (relecture) : la CSP de `/l/*` est plus stricte que la spec : `img-src 'self'` seul, pas de `data:` ni `blob:`. La tâche 34 ne doit pas compter sur `data:` (pas d'image en URL data: sur la page invitée) ; élargir la CSP seulement avec un test et une raison écrite.
- [x] **29. Jeton absent des journaux et de Sentry** [security]
  - Fichiers : `src/lib/sentry-options.ts` (`beforeSend` : `/l/<jeton>` → `/l/[token]` dans l'URL de requête, le fil d'actions, le nom de transaction, les messages et les tags), vérifier qu'aucun `console.*` ni message d'erreur ne cite le jeton
  - Test à écrire d'abord : `src/lib/sentry-options.test.ts`, `src/lib/sentry-client-envelope.test.ts` étendu — « un événement portant `/l/<jeton>` à ces quatre endroits ressort nettoyé », « un message d'erreur de la page invitée ne contient pas le jeton »
  - Fini quand : tests verts ; la limite des journaux d'exécution de Vercel est écrite dans `docs/runbooks/` (au `/handoff`), Q13 rappelée
- [x] **30. Ably : publication serveur et jetons d'abonnement** [security]
  - Correctif (relecture) : `rev` avance désormais pour le partage (création, régénération, révocation effective, dans la transaction sous `lockList`, via `bumpRev`) ; le signal publie ce nouveau `rev` (ancien canal pour révocation et régénération), donc un invité à jour ne l'ignore plus (tâche 31).
  - Fichiers : `package.json` (`ably`, version épinglée, > 14 jours, justification de taille et de chargement différé dans le commit), `src/modules/shopping/realtime.ts` (`publishRev(channelId, rev)`, message `{ rev }` seul), `src/app/(app)/lists/shopping/realtime-token.ts` et `src/app/l/[token]/realtime-token.ts` (jeton `subscribe` seul, un seul canal, 10 minutes, propriétaire sur session valide, invité sur lien valide non révoqué), `src/env.ts` (`ABLY_API_KEY` optionnelle : sans elle, publication ignorée sans erreur et rattrapage seul), `src/modules/shopping/channel-name.ts` (`channelName(channelId)` : canal préfixé par environnement, `prod:` en production, `preview:` sur les previews, `dev:` en local, préfixe dérivé côté serveur de `VERCEL_ENV` — jamais du client, jamais d'un paramètre ; le client reçoit le nom complet avec le jeton)
  - Canaux préfixés (décision d'Antoine, 2026-11-28) : publication et jeton d'abonnement passent tous deux par `channelName` ; le jeton ne couvre que le canal préfixé de l'environnement qui l'émet
  - Test à écrire d'abord : `realtime.test.ts` — « le préfixe vient de `VERCEL_ENV` (production → `prod:`, preview → `preview:`, absent → `dev:`) et d'aucune entrée client », « un jeton émis sur une preview ne peut pas s'abonner à un canal `prod:` », « la publication se fait sur le canal préfixé », « le message ne contient que `rev` », « l'échec de publication ne fait pas échouer l'écriture », « le jeton d'invité n'a que `subscribe` sur le canal de sa liste, 10 minutes », « un lien révoqué n'obtient pas de jeton », « un jeton d'un autre canal est refusé » (client Ably factice ; aucune clé réelle dans les tests)
  - Fini quand : publication branchée aux écritures de l'app (tâches 6, 7, 8) et de l'invité (tâche 28), tests verts
  - Réalisé (2026-11-29) : `@ably/pubsub-device` 3.1.0 (navigateur, `/modular`, chargé à la demande) et `@ably/pubsub-server` 3.1.0 (devDependency, test de signature seulement), épinglés sans `^`, publiés le 2026-11-11 (plus de 14 jours) comme leur dépendance exacte `@ably/pubsub-core` 3.1.0 ; aucune exclusion `minimumReleaseAgeExclude`, aucun build script. Ils remplacent `ably` 2.30.0, refusé par un compte MAU (erreur 40168, ADR-011). Mainteneurs : équipe Ably (dépôt `ably/ably-pubsub-js`, Apache-2.0, provenance SLSA). Autres dépendances directes : `ws`, `got`, `ulid`, `dequal`, `fastestsmallesttextencoderdecoder`, déjà dans l'arbre (`@ably/msgpack-js` et `bops` en moins). Taille : fichier modulaire de `@ably/pubsub-device` 344 Ko décompressé, 75,7 Ko gzip avant élagage, hors bundle initial.
  - Choix : **le SDK ne sert que le navigateur** (WebSocket, reconnexion, renouvellement de jeton : tâche 31, import dynamique). Côté serveur, aucun SDK : publication par l'API REST d'Ably (`fetch`, `POST /channels/<canal>/messages`, clé en en-tête Authorization, délai 2 s) et jeton d'abonnement signé à la main (HMAC-SHA256 du même texte que `auth.createTokenRequest`, vérifié par un test contre le SDK) remis au client comme demande de jeton (`authCallback`). Raison : moins de code chargé sur Vercel, aucune dépendance Node (`got`, `ws`) dans les fonctions. Le SDK n'est importé par aucun fichier de `src/` à ce jour (seul `realtime.test.ts`, pour le verrou de signature) : hors du bundle initial par construction ; à revérifier par `pnpm test:build` quand la tâche 31 l'importera.
  - Point de publication : `runWebAction` (`src/app/(app)/web-action.ts`), point d'entrée unique des écritures du canal web, APRÈS le retour de `runActionWithToken` (transaction commitée ; un échec ou rollback ne publie rien), envoyé après la réponse (`after`, `src/lib/defer-after-response.ts`). `rev` et `channel_id` relus en base (`getShoppingChannel`, `write-signal.ts`). Révoquer et régénérer : canal lu AVANT l'action et signal sur l'ANCIEN canal. Invité : `src/app/l/[token]/publish.ts` après `guest.add_item` / `guest.set_checked`, relecture par `guest.read_list` (aucune fonction SQL ajoutée). `setAisleOrder` et `clearChecked` sans rien à vider ne publient pas.
  - Prouvé seulement en CI ou sur preview : lecture réelle de `getShoppingChannel` et de `guest.read_list` (tests de base, migrations 0012-0014 non appliquées en local) ; publication et jeton contre un vrai compte Ably (aucune clé dans les tests ; tâche 35).
- [x] **31. Client temps réel et rattrapage**
  - Fichiers : `src/components/shopping/useShoppingSync.ts` (chargement différé du SDK, compare `rev`, relit la liste), `src/components/shopping/ShoppingSyncProvider.tsx`
  - Test à écrire d'abord : `useShoppingSync.test.tsx` — « un `rev` plus récent déclenche la relecture », « un `rev` ancien est ignoré », « relecture à la reconnexion du canal, au retour au premier plan (`visibilitychange`) et au retour du réseau (`online`) », « le jeton est renouvelé avant son expiration », « la modification du porteur de l'écran reste optimiste » ; `tests/build/initial-bundle.test.ts` — « le SDK n'est pas dans le bundle initial » (suivre l'indirection `.A(<id>)`, gotcha)
  - Fini quand : tests verts, aucun état reconstruit à partir des seuls messages
- [x] **32. CSP `connect-src` Ably par route** (les origines Ably sont les mêmes pour tous les canaux ; le préfixe d'environnement ne change rien à la CSP, à vérifier par le test)
  - Fichiers : `src/lib/security-headers.ts`, `src/proxy.ts`
  - Test à écrire d'abord : `tests/security/csp-routes.test.ts` — « `connect-src` ouvre les origines Ably (HTTPS et WebSocket) seulement sur `/lists/shopping` et `/l/[token]`, nulle part ailleurs », « le nonce reste en place », « aucune autre directive ne change »
  - Fini quand : tests verts, vérifié sur `next start`
- [ ] **33. Feuille « Partager » : lien, QR, partage natif, régénérer, révoquer** `[security]` (relue et auditée)
  - Fichiers : `src/components/shopping/ShareSheet.tsx`, `src/app/(app)/lists/shopping/share-actions.ts` (Server Actions `[security]`), `messages/{fr,en}.json`
  - Test à écrire d'abord : `ShareSheet.test.tsx` — « le lien, le QR et Copier s'affichent à la création et à la réouverture », « le partage natif n'est proposé que si `navigator.share` existe », « clé absente : « Lien actif — régénérer pour l'afficher ici » sans erreur », « régénérer et révoquer demandent confirmation », « le jeton n'est écrit dans aucun attribut ni journal »
  - Note : l'écran s'appuie sur `keyRejected` (renvoyé par `getShareStatus`/`revealShareLink`) pour « régénérer pour l'afficher ici » ; Sentry ne reçoit qu'un signal par processus et par raison (`share-key-report.ts`), le message à l'utilisateur ne dépend donc pas de Sentry.
  - Note (audit tâche 27) : le registre renvoie `{ revealable, token }` ; l'URL et le QR sont composés côté serveur dans `share-actions.ts`. Le test « jeton dans aucun attribut ni journal » vise cette forme, et le jeton ne doit passer dans aucun log ni aucune URL (vérifier ici).
  - Fini quand : tests verts ; **essai de scan du QR par Antoine sur iPhone**
- [x] **34. Page invitée : écran, pastille « invité », synchro des deux côtés**
  - Fichiers : `src/components/shopping/GuestList.tsx`, `src/components/shopping/GuestBadge.tsx` (pastille sur les articles `added_by_guest` côté propriétaire), `src/app/l/[token]/page.tsx`
  - Test à écrire d'abord : `GuestList.test.tsx` — « l'invité ajoute et coche, sans aucune option de suppression, renommage ni vidage », « un ajout d'Antoine apparaît chez l'invité sans recharger », « « article retiré » sans erreur bloquante si l'article a disparu », « saisie limitée à 80 caractères » ; `GuestBadge.test.tsx`
  - Fini quand : page conforme à la charte, mobile d'abord, aucune ressource externe, tests verts
- [ ] **35. Pare-feu, e2e du partage, QA**
  - Fichiers : `e2e/listes-partage.spec.ts` (scénarios 4, 5, 6, 7 ; deux contextes de navigateur), geste d'Antoine : règle de pare-feu `/l/*`
  - Test à écrire d'abord : le fichier e2e lui-même ; clé Ably de test hors CI (le test de synchro instantanée est joué sur preview ou en local avec la clé d'Antoine, jamais en CI)
  - Fini quand : e2e vert, la règle de pare-feu testée (12 GET passent, le 11ᵉ POST refusé en 403, gotcha), suite complète verte avant la PR, `/qa listes` sur les scénarios 4 à 7

---

# PR C — Wishlist et Bucket List

## Tâches

- [x] **36. Migration 0016 : catégories, souhaits, bucket** [security] (codée, relue, auditée ; vérifiée par la CI de `main` verte, run 46450818558, 2026-11-30)
  - Fichiers : `src/db/schema/lists.ts`, `drizzle/0016_lists_categories_wishlist_bucket.sql`, `tests/factories/lists.ts`
  - Livré : colonne `kind` (CHECK d'égalité, aucun droit d'écriture) sur `wishlist_items` et `bucket_items`, avec FK composite `(workspace_id, category_id, kind)` vers `list_categories` ; `name` et `key` ≤ 40 ; `category_id NOT NULL` aussi pour `bucket_items` ; `price_cents` entre 0 et 100000000 ; `url` et `image_url` en `https://`, ≤ 2048 ; policy DELETE de `list_categories` qui refuse « Autre » (clé `other`) en base.
  - Test à écrire d'abord : `tests/db/isolation-lists.test.ts` — « le workspace B ne lit ni n'écrit rien chez A » pour `list_categories`, `wishlist_items`, `bucket_items` ; « `price_cents` négatif refusé », « priorité hors liste refusée », « `kind` hors `wishlist|bucket` refusé », « une catégorie de base est unique par (workspace, kind, clé) » ; `tests/db/migration-0016.test.ts` (CHECK comparés au catalogue) ; « la base refuse de supprimer « Autre », même vide », « `price_cents` à 100000000 accepté, +1 refusé »
  - Fini quand : RLS dans la migration, une policy par verbe, rétrocompatible, tests verts sur la base éphémère
- [x] **37. Module des catégories** [security] (codée, relue, auditée ; vérifiée par la CI de `main` verte, run 46450818558, 2026-11-30)
  - Fichiers : `src/modules/categories/queries.ts`, `mutations.ts` (`ensureBaseCategories` idempotent par workspace et par `kind`, `saveCategory`, `removeCategory` : les éléments passent en « Autre », « Autre » indestructible), `src/modules/categories/base.ts` (jeux de base de la spec Q5, clés stables), libellés FR/EN dans `messages/`
  - Test à écrire d'abord : `queries.test.ts`, `mutations.test.ts`, `isolation.test.ts` — « les catégories de base apparaissent une fois même après deux appels », « une catégorie non renommée suit la langue, renommée elle est figée », « supprimer une catégorie reclasse ses souhaits en « Autre » », « « Autre » ne se supprime pas », « isolation entre workspaces »
  - Consignes de relecture : `removeCategory` reclasse dans « Autre » (clé `other`, même workspace et même `kind`) puis supprime, dans une transaction ; traduit 23503 (ajout concurrent) et 23514 (retour au libellé traduit d'une catégorie sans clé) en messages clairs. `ensureBaseCategories` en `ON CONFLICT (workspace_id, kind, key) DO NOTHING`, appelé avant tout ajout (`category_id NOT NULL`). `key` n'est jamais accepté depuis un paramètre.
  - Fini quand : tests verts
- [x] **38. Module Bucket List** [security] (codée, relue, auditée ; vérifiée par la CI de `main` verte, run 46450818558, 2026-11-30)
  - Fichiers : `src/modules/bucket/queries.ts`, `mutations.ts` (ajouter, modifier, cocher, supprimer ; tri : non faits par date croissante, sans date en dernier ; faits à part), `schemas.ts`
  - Test à écrire d'abord : `queries.test.ts`, `mutations.test.ts`, `isolation.test.ts` — « tri des non faits », « cocher range dans les faits », « catégorie d'un autre workspace refusée », « 120 caractères maximum »
  - Consignes de relecture : libellés sans caractères de contrôle ni catégorie Cf (comme `cleanLabel`) ; test d'architecture correspondant.
  - Fini quand : tests verts
- [x] **39. Module Wishlist (sans aperçu de lien)** [security] (codée, relue, auditée ; vérifiée par la CI de `main` verte, run 46450818558, 2026-11-30)
  - Fichiers : `src/modules/wishlist/queries.ts`, `mutations.ts`, `schemas.ts` (lien https ≤ 2048, prix en euros saisi converti en `price_cents` entier sans flottant, priorité, catégorie)
  - Test à écrire d'abord : `queries.test.ts`, `mutations.test.ts`, `isolation.test.ts` — « « 19,90 » devient 1990 centimes, « 19.9 » aussi, « 1e3 » est refusé », « un lien `http://` est refusé à l'enregistrement », « acheté déplace dans la section repliée », « isolation »
  - Consignes de relecture : `imageUrl` absent des schémas zod des actions (seul l'aperçu SSRF l'écrit) ; libellés sans caractères de contrôle ni catégorie Cf (comme `cleanLabel`) ; test d'architecture correspondant.
  - Fini quand : tests verts, aucun flottant monétaire
- [x] **40. Garde d'adresses réseau (SSRF)** [security]
  - Fichiers : `src/modules/wishlist/ip-guard.ts` (fonction pure : refuse privées, bouclage, lien-local, CGNAT `100.64.0.0/10`, multicast, réservées, IPv4 mappée en IPv6, adresses de métadonnées `169.254.169.254` et `fd00:ec2::254`). Décision : toute adresse `::ffff:0:0/96` est refusée, y compris `::ffff:8.8.8.8` ; NAT64 et IPv4-compatible refusés ; `classifyHost` rend `{ kind: "name", name }` normalisé
  - Test à écrire d'abord : `ip-guard.test.ts` — un test par plage de la spec (`127.0.0.1`, `10.x`, `172.16–31.x`, `192.168.x`, `169.254.169.254`, `100.64.x`, `[::1]`, `fc00::/7`, `fe80::/10`, `::ffff:10.0.0.1`, `0.0.0.0`) et des adresses publiques acceptées ; formes d'écriture trompeuses (octal, hexadécimal, entier unique) refusées avant résolution
  - Fini quand : fonction pure, tests verts
- [x] **41. Récupération de l'aperçu d'un lien** [security]
  - Fichiers : `src/modules/wishlist/link-preview.ts` (`https` et port 443 seulement, pas d'identifiants dans l'URL ; résolution DNS de toutes les adresses (A et AAAA) puis refus si l'une est interdite ; **connexion à l'adresse vérifiée** avec SNI du nom d'hôte, sans seconde résolution ; redirections à la main, 3 au plus, chaque saut revérifié ; délai total 4 s ; lecture limitée à 512 Kio ; `Content-Type` `text/html` seulement ; aucun cookie ni en-tête de l'utilisateur ; `og:image`/`twitter:image` et `og:title` lus dans les balises `<meta>` du début de la page ; URL d'image revérifiée https ≤ 2048 ; titre nettoyé et tronqué ; erreurs génériques), module Node seulement (pas de runtime edge)
  - Test à écrire d'abord : `link-preview.test.ts` (serveur HTTPS local factice et résolveur factice, aucune requête réelle) — un test par refus de la spec : `http://`, port ≠ 443, `https://user:pass@…`, `localhost`, nom qui résout vers une adresse privée, nom à deux adresses dont une privée, redirection vers une adresse privée, 4 redirections, réponse de plus de 512 Kio, délai de plus de 4 s, contenu non HTML ; « la connexion part vers l'adresse vérifiée, pas vers une seconde résolution (DNS qui change entre deux appels) » ; « un lien public renvoie titre et image » ; aucun message d'erreur ne cite l'adresse ni le réseau
  - Consignes (relecture tâche 40) : passer `url.hostname` à `classifyHost` ; utiliser le `name` normalisé pour la résolution et le SNI ; test avec des URL trompeuses (`https://0x7f.1/`, `https://[::ffff:7f00:1]/`) par le chemin réel.
  - Consignes (audit tâche 39) : l'URL d'image est revérifiée https ≤ 2048 ET l'hôte littéral IP privée ou `localhost` est refusé avec le garde de la tâche 40.
  - Fini quand : tests verts ; aucune nouvelle dépendance ; `// @vitest-environment node`
- [x] **42. Server Action d'aperçu et intégration à l'ajout** [security] (codée, relue, auditée ; vérifiée par la CI de `main` verte, run 46450818558, 2026-11-30)
  - Fichiers : `src/app/(app)/lists/wishlist/actions.ts` (`previewLink`, `addWishlistItem`, `updateWishlistItem`, `markPurchased`, `removeWishlistItem`), `src/modules/wishlist/mutations.ts`
  - Test à écrire d'abord : `actions.test.ts` — « l'échec de l'aperçu crée le souhait sans image et sans erreur bloquante », « le titre n'est pré-rempli que si le champ est vide », « refuse sans session », « l'URL d'image stockée est une URL https revérifiée »
  - Consignes (relecture tâche 39) : `updateWishlistItem` doit relancer l'aperçu quand le lien change (`updateItem` efface `image_url`) ; l'action et l'écran retirent les espaces autour du prix avant `parsePriceCents` (le module les refuse).
  - Consigne (audit tâche 41) : limite de débit par utilisateur sur `previewLink`.
  - Consignes (audit tâche 39) : appeler `setItemImage(workspaceId, itemId, imageUrl, forUrl, tx)` avec `forUrl` = le lien canonique dont l'aperçu vient ; `{ applied: false }` (lien changé pendant l'aperçu) n'est pas une erreur, l'action l'ignore.
  - Fini quand : tests verts, `unstable_rethrow` en tête des `catch`, `settleAction` côté client
- [x] **43. Actions du registre : souhaits, bucket, catégories** [security] (codée, relue, auditée ; vérifiée par la CI de `main` verte, run 46450818558, 2026-11-30)
  - Fichiers : `src/modules/wishlist/actions.ts`, `src/modules/bucket/actions.ts`, `src/modules/categories/actions.ts`, `src/modules/actions/registry.ts`, descriptions FR/EN
  - Test à écrire d'abord : `actions.test.ts` de chaque module, `registry.test.ts` — « le canal `assistant` ajoute exactement `wishlist.addItem`, `bucket.addItem` et les lectures de la spec », « `previewLink` n'est pas au registre (appel réseau sortant) », « chaque action refuse un `ctx` incomplet », « isolation »
  - Consignes (audit tâche 39) : test d'architecture : seuls `link-preview.ts` et l'action d'aperçu importent `wishlist/image`.
  - Consignes (relecture tâche 41) : test d'architecture : seuls `link-preview.ts` et l'action d'aperçu importent `link-preview` et `wishlist/image` ; l'action d'aperçu appelle `fetchLinkPreview(url)` sans second argument (verrou `deps` posé dans `architecture.test.ts`).
  - Décision (relecture tâche 42) : les écritures wishlist (add/update/markPurchased/remove) passent par `runWebAction`/le registre comme les Courses ; `service.ts` se réduit à `attachImage` ; le résultat de l'action du registre indique si le lien a changé (pour relancer l'aperçu) ; test d'architecture : seuls `link-preview.ts`, l'action d'aperçu et `service.ts` (`attachImage`) importent `wishlist/image`.
  - Consigne (tâche 43, assistant) : `wishlist.listItems` et `bucket.listItems` exposés à l'assistant portent du texte saisi ou tiers (titres d'aperçu de pages web) : même question ouverte que `shopping.listItems` (handoff) à traiter avant tout branchement de l'assistant (BRAIN-94).
  - Forme retenue (tâche 43) : `wishlist.updateItem` rend `{ item, linkChanged, link }` (`link` = lien canonique nouveau si `linkChanged`, sinon `null`), calculé dans la même transaction que la modification ; jamais d'`imageUrl` en paramètre ni en champ à part. L'écran (`addWishlistItem`, `updateWishlistItem`, `markPurchased`, `removeWishlistItem`) passe par `runWebAction` ; `previewLink` reste une Server Action directe ; `service.ts` ne garde que `attachImage`. Les catégories sont une fabrique par `kind` (`src/modules/categories/actions.ts`). `web-action.ts` réduit l'erreur journalisée des actions `wishlist.*` et `bucket.*` (comme le partage), pour garder le test « aucune erreur brute » de l'écran.
  - Fini quand : noms de la spec déclarés, tests verts
- [x] **44. CSP `img-src https:` sur `/lists/wishlist` seulement** [security] (politique de route corrigée le 2026-11-29 : `Referrer-Policy: same-origin` et non `no-referrer`, pour que le Referer d'une Server Action porte le `next` de QA-1 ; `WishlistImage` garde `referrerPolicy="no-referrer"` ; verrou `tests/security/csp-routes.test.ts`) **Remplacé le 2026-12-02** : une seule CSP pour toute la section `/lists/*` ; voir `docs/features/listes-navigation/spec.md` et ADR-011, point 8.
  - Fichiers : `src/lib/security-headers.ts`, `src/proxy.ts`
  - Test à écrire d'abord : `tests/security/csp-routes.test.ts` (étendu) — « `https:` figure dans `img-src` de `/lists/wishlist` et de ses sous-chemins, et nulle part ailleurs : `/l/[token]`, `/lists/shopping`, `/lists/bucket`, `/dashboard`, `/login`, `/settings` », « les autres directives de `/lists/wishlist` sont inchangées »
  - Consignes (audit tâche 39) : ne pas ouvrir `img-src` à `https:` sans la revérification de l'hôte d'image (tâche 41).
  - Fait (tâche 44) : `isWishlistPath` (`src/lib/security-headers.ts`) travaille sur le chemin brut de `request.nextUrl.pathname`, sans décodage : `/lists/wishlist` et sous-chemins à segments `[A-Za-z0-9_-]`, slash final admis ; `%`, `.`, `\`, `//`, casse différente refusés (CSP de base). Option `remoteImages` de `contentSecurityPolicy` (sans effet sur la page invitée), posée par `src/proxy.ts`. Aucun `connect-src` Ably sur la Wishlist. **Remplacé le 2026-12-02** : `isWishlistPath` a cédé la place à `cspSection` (`src/lib/csp-section.ts`), voir `docs/features/listes-navigation/spec.md`.
  - Risque résiduel : `img-src https:` autorise toute image https depuis le navigateur ; le nom d'hôte de l'image n'est pas résolu côté serveur (`checkImageUrl` refuse seulement les IP littérales et les noms locaux) : risque d'un GET aveugle depuis le navigateur vers un nom public résolvant vers le réseau local ; proxy d'images = ticket déjà noté.
  - Décision (relecture, à confirmer par Antoine, signalée dans la PR) : la CSP est par document, un `next/link` ne la change pas. On garde la CSP stricte par route et toute navigation de notre périmètre qui ENTRE dans `/lists/wishlist` impose un rechargement complet (`<a href>` simple ou `window.location.assign`, pas `next/link`) : contrôle segmenté des Listes et tuile Wishlist du tableau de bord (tâche 48), et sortie de la Wishlist vers Courses/Bucket par ce même contrôle. La barre d'onglets et la barre latérale ne changent pas (hors périmètre, BRAIN-83) : l'onglet Listes mène à `/lists` puis `/lists/shopping`, l'accès normal à la Wishlist passe donc par le contrôle segmenté. **Remplacé le 2026-12-02** : une seule CSP pour toute la section `/lists/*` ; voir `docs/features/listes-navigation/spec.md` et ADR-011, point 8.
  - Limite assumée : quitter la Wishlist par la barre d'onglets ou la barre latérale (sans rechargement) laisse `img-src https:` actif sur la page suivante jusqu'au prochain rechargement (images seulement, ni script ni connexion). Même défaut déjà présent de `/dashboard` vers `/lists/shopping` (CSP Ably), hors de cette PR. **Remplacé le 2026-12-02** : une seule CSP pour toute la section `/lists/*` ; voir `docs/features/listes-navigation/spec.md` et ADR-011, point 8.
  - Fini quand : tests verts. Vérification « `next start` avec une vraie image distante » reportée aux tâches 45 et 49 (l'écran n'existe pas encore, pas d'accès internet) : e2e avec image servie par un serveur local, puis QA.
- [x] **45. Écran Wishlist** (e2e de la tâche 49 écrits le 2026-11-29, `e2e/listes-envies.spec.ts` : image interceptée affichée, aucun Referer, session expirée → connexion → image ; à rejouer, voir 49) (codée, relue et auditée ; vérifiée par la CI de `main` verte, run 46450818558, 2026-11-30)
  - Fichiers : `src/app/(app)/lists/wishlist/page.tsx`, `loading.tsx`, `error.tsx`, `src/components/wishlist/WishlistList.tsx`, `WishlistRow.tsx`, `WishlistForm.tsx` (coller un lien → aperçu, titre, prix, priorité, catégorie), `WishlistImage.tsx` (`referrerpolicy="no-referrer"`, chargement différé, repli visuel)
  - Test à écrire d'abord : `WishlistForm.test.tsx`, `WishlistImage.test.tsx` — « le lien collé lance l'aperçu et pré-remplit le titre vide », « l'échec laisse le formulaire utilisable », « l'image en erreur affiche le repli », « acheté déplace dans la section repliée », « prix saisi en euros affiché en euros » ; `e2e/listes-envies.spec.ts` (scénario 8)
  - Consigne (tâche 43) : la page appelle `bootstrapListCategories(token, workspaceId, "wishlist")` (`src/modules/categories/load.ts`, appelle `ensureBaseCategories` dans sa propre transaction d'écriture) AVANT de lister les catégories ; idempotent, sans effet si le jeu existe. La lecture `wishlist.listCategories` du registre n'écrit rien (liste vide sur un workspace neuf).
  - Fini quand : mobile d'abord, charte DESIGN.md, tests verts ; image distante affichée sur `next start` sans violation CSP (reporté de la tâche 44), e2e « `/lists/shopping` → contrôle segmenté → Wishlist → image locale affichée (serveur d'image local) » et « tuile Wishlist du tableau de bord → image affichée » ; vérification `next start` avec image servie par un serveur local ; aucune redirection de Server Action ni commande de palette vers `/lists/wishlist` sans rechargement complet (ex. connexion `/login?next=/lists/wishlist` : l'action renvoie le chemin et le client fait `window.location.assign`) ; e2e : session expirée sur la Wishlist → connexion → image affichée ; test e2e ou unitaire : le serveur d'image local ne reçoit aucun en-tête `Referer`
- [x] **46. Gestion des catégories** `[security]` (audit court : enveloppes minces sur le registre audité à la tâche 43 ; Server Actions qui écrivent : `src/app/(app)/lists/{wishlist,bucket}/category-actions.ts` ; audit court passé) (codée, relue, auditée ; vérifiée par la CI de `main` verte, run 46450818558, 2026-11-30)
  - Fichiers : `src/components/lists/CategoryManager.tsx` (créer, renommer, supprimer ; partagé Wishlist et Bucket par le paramètre `kind`), actions web des catégories
  - Test à écrire d'abord : `CategoryManager.test.tsx` — « créer, renommer, supprimer reclasse en Autre », « « Autre » sans bouton de suppression », « libellés de base traduits tant qu'ils ne sont pas renommés » ; `e2e/listes-envies.spec.ts` (scénario 9)
  - Consigne (tâche 43) : le gestionnaire s'appuie sur des catégories déjà posées par la page de sa liste (`bootstrapListCategories`, voir tâches 45 et 47) ; `saveCategory` et `removeCategory` restent au canal web.
  - Fini quand : tests verts
- [x] **47. Écran Bucket List** `[security]` (audit court : enveloppes minces sur le registre audité à la tâche 43 ; Server Actions qui écrivent : `src/app/(app)/lists/bucket/actions.ts`, `category-actions.ts` ; audit court passé) (codée, relue, auditée ; vérifiée par la CI de `main` verte, run 46450818558, 2026-11-30)
  - Fichiers : `src/app/(app)/lists/bucket/page.tsx`, `loading.tsx`, `error.tsx`, `src/components/bucket/BucketList.tsx`, `BucketForm.tsx`
  - Test à écrire d'abord : `BucketList.test.tsx` — « un tap coche et range dans « Faits » », « tri par date, sans date en dernier », « date passée acceptée » ; `e2e/listes-envies.spec.ts` (scénario 10)
  - Consigne (tâche 43) : la page appelle `bootstrapListCategories(token, workspaceId, "bucket")` (`src/modules/categories/load.ts`) dans sa propre transaction AVANT de lister ; idempotent, sans effet si le jeu existe.
  - Fini quand : tests verts, mobile d'abord
- [x] **48. Contrôle segmenté complet, tuile Wishlist, i18n** (e2e du parcours segmenté et de la tuile avec image interceptée écrits le 2026-11-29, à rejouer, voir 49 ; e2e des Courses à rejouer avant la PR, informer la session BRAIN-83 : le contrôle segmenté s'ajoute au-dessus de `/lists/shopping`) (codée, relue, auditée ; vérifiée par la CI de `main` verte, run 46450818558, 2026-11-30)
  - Fichiers : `src/app/(app)/lists/layout.tsx` (Courses · Wishlist · Bucket List), `src/modules/dashboard/tiles.ts`, `src/components/bento/WishlistTile.tsx`, `messages/{fr,en}.json`
  - Test à écrire d'abord : `layout.test.tsx` — « les trois segments mènent aux trois routes », `WishlistTile.test.tsx` — « nombre de souhaits non achetés, tuile vide propre », `tests/i18n` complet
  - Consigne (tâche 44) : tout lien qui entre dans `/lists/wishlist` (contrôle segmenté, tuile) est un `<a href>` simple, rechargement complet, jamais `next/link`. **Remplacé le 2026-12-02** : une seule CSP pour toute la section `/lists/*` ; voir `docs/features/listes-navigation/spec.md` et ADR-011, point 8.
  - Fini quand : navigation complète, aucun texte en dur, tests verts ; e2e « `/lists/shopping` → contrôle segmenté → Wishlist → image locale affichée (serveur d'image local) » et « tuile Wishlist du tableau de bord → image affichée » ; vérification `next start` avec image servie par un serveur local ; aucune redirection de Server Action ni commande de palette vers `/lists/wishlist` sans rechargement complet (ex. connexion `/login?next=/lists/wishlist` : l'action renvoie le chemin et le client fait `window.location.assign`) ; e2e : session expirée sur la Wishlist → connexion → image affichée ; test e2e ou unitaire : le serveur d'image local ne reçoit aucun en-tête `Referer`
- [x] **49. e2e des envies, QA, docs** `[security]` (connexion `/login?next=/lists/wishlist` : touche l'auth et la session)
  - Fichiers : `e2e/listes-envies.spec.ts` (scénarios 8 à 11, 12 côté Wishlist et Bucket), `docs/architecture.md`
  - Test à écrire d'abord : le fichier e2e lui-même (le scénario `https://localhost:3000` prouve l'absence d'erreur bloquante)
  - Fini quand : e2e vert, suite complète verte avant la PR, `/impeccable critique` passé, `/qa listes` sur les scénarios 8 à 11 ; e2e avec image servie par un serveur local sur `next start` (CSP `https:` de la tâche 44, reportée) et refus des images ailleurs que sur `/lists/wishlist` ; e2e « `/lists/shopping` → contrôle segmenté → Wishlist → image locale affichée (serveur d'image local) » et « tuile Wishlist du tableau de bord → image affichée » ; vérification `next start` avec image servie par un serveur local ; aucune redirection de Server Action ni commande de palette vers `/lists/wishlist` sans rechargement complet (ex. connexion `/login?next=/lists/wishlist` : l'action renvoie le chemin et le client fait `window.location.assign`) ; e2e : session expirée sur la Wishlist → connexion → image affichée ; test e2e ou unitaire : le serveur d'image local ne reçoit aucun en-tête `Referer`
  - État (2026-11-30) : e2e `listes-envies` verts sur `next start` ; `/qa listes` : 12 scénarios PASS (`qa-report.md`) ; `/impeccable critique` passé (suivis en Tickets) ; audit sécurité SÛR ; suite complète `pnpm test` : à vérifier sur la CI de #27 avant fusion.
  - État (2026-11-29) : FAIT : connexion `/login?next=/lists/wishlist` par rechargement complet (`signIn` renvoie `{ reload }` issu de `returnPath`, `LoginForm` appelle `window.location.assign`, tests unitaires verts) ; e2e écrits (`e2e/listes-envies.spec.ts` : CSP par route avec image interceptée sans réseau et sans Referer vers un tiers, parcours segmenté, tuile, session expirée, Pro ; `e2e/listes-langue.spec.ts` : langue Wishlist et Bucket List, dans le projet `langue` car elle change la langue du compte partagé) ; `docs/architecture.md` à jour. Vérifiés par `tsc` et eslint seulement. RESTE : (1) rejouer ces e2e (`--workers=1`, `next start` sur port libre) sur la CI éphémère de la PR ou après fusion et `pnpm db:migrate` (migration 0016 sur aucune base à ce jour) ; (2) `/qa listes` scénarios 8 à 11 ; (3) `/impeccable critique` ; (4) suite complète avant la PR. Case laissée décochée jusque-là.
  - Connexion `/login?next=/lists/wishlist` : un `redirect()` d'action est une navigation sans rechargement (CSP de `/login` sans `https:`) ; faire recharger la page (l'action renvoie le chemin, le client appelle `window.location.assign`) ; e2e session expirée → connexion → image affichée.

## Corrections QA

<!-- Alimenté par /qa. Même format que les tâches. -->

## Tickets (hors de cette feature)

- Doublons de la PR C à factoriser : hook de coche différée partagé (`WishlistList`, `BucketList`, Courses), Menu de ligne partagé, `error.tsx` et `category-actions` dupliqués.
- Courses hors ligne : BRAIN-74 (déjà créé).
- CSP Wishlist (audit tâche 44) : n'ouvrir `https:` que si `nextUrl.pathname` ET `new URL(request.url).pathname` correspondent (cas `/_next/data/…/lists/wishlist.json`) ; bfcache/popstate : aucun cas mixte constaté. **Remplacé le 2026-12-02** : une seule CSP pour toute la section `/lists/*` ; voir `docs/features/listes-navigation/spec.md` et ADR-011, point 8.
- BRAIN-94 : `wishlist.listItems` et `bucket.listItems` ouverts au canal assistant (tâche 43) : titres d'aperçu de pages web et libellés saisis, même traitement que `shopping.listItems` (délimiter les données) avant tout branchement de l'assistant.
- Liste blanche d'origines pour le lien partagé si un domaine personnalisé est branché (`VERCEL_PROJECT_PRODUCTION_URL` peut rester le domaine Vercel du projet).
- `shopping.listItems` est ouvert au canal assistant : délimiter les données, marquer `addedByGuest` ou exclure les articles invités avant tout branchement de l'assistant (reprise l.133).
- Aperçu de lien (audit tâche 41) : (a) BRAIN-96 : résolution DNS par `dns.promises.Resolver({ timeout, tries: 1 })`, annulable (c-ares), au lieu de `dns.lookup` qui occupe un fil de travail jusqu'à 30 s ; (b) BRAIN-97 : Sentry, `beforeBreadcrumb` qui retire les fils `http` dont l'hôte n'est ni l'app ni Neon (le domaine d'un souhait peut partir chez Sentry) ; (c) verrou de `deps` par export séparé (`fetchLinkPreview(url)` public + variante de test) plutôt que par expression régulière ; (d) proxy d'images côté serveur si le risque « GET aveugle vers le réseau local depuis le navigateur » devient un sujet ; (e) exception gitleaks sur `tests/fixtures/tls-test-cert.ts` si un scanner arrive, et mention dans la PR ; (f) revérifier `NODE_USE_ENV_PROXY` si Vercel passe cette variable.
- `pnpm test:build` à jouer avant la PR B (`initial-bundle`, `share-qr-bundle`).
- Rotation de `SHARE_TOKEN_KEY` avec outil de re-chiffrement (le format `v1.` le permet).
- BRAIN-95 : plafond du nombre de catégories par liste (`list_categories`, création sans limite aujourd'hui) : à poser avant l'ouverture de `saveCategory` à l'assistant (aujourd'hui web seul, verrouillé par `registry.test.ts`), comme `MAX_ITEMS_PER_LIST` (compté sous verrou consultatif du workspace) ; pas de plafond maintenant.
- `runWebAction` : réduire toute erreur brute du pilote au journal et à Sentry (étiquette SQLSTATE seule, comme `errorTag`) pour TOUTES les actions, pas seulement le partage, `wishlist.*` et `bucket.*` (`REDUCED_ACTION`, `src/app/(app)/web-action.ts`).
- Jeton dans le fragment d'URL si l'usage s'étend à des tiers moins proches (spec Q13).
- `list_categories.key` : CHECK limité aux clés de base connues.
- `char_length(title) <= 120` en plus du `btrim` (déjà dans le CHECK de titre : à vérifier sur wishlist et bucket).
- Question à Antoine : « Autre » est-elle renommable ? (`GRANT UPDATE (name)` le permet aujourd'hui).
- Rayons personnalisés, ordre manuel des articles dans un rayon, quantité structurée.
- Le jour où Neon Realtime gère la RLS (ADR-011) : réévaluer le transport.
- Pool `app_guest` sans limites : `max` 2-3, `connectionTimeoutMillis`, `statement_timeout` (option de `createPool`).
- Règle eslint : `new Pool` interdit hors `src/db/pool.ts`.
- Frontière eslint sur `src/db/**` pour `guest-db` (aujourd'hui seuls `src/**` hors db et la page invitée sont couverts).
- Clé de test évidente refusée par `SHARE_TOKEN_KEY` (octets identiques, ex. 32 × `A`).
- Chiffré décodé en base64url strict (rejeter les caractères hors alphabet au lieu de les ignorer).
- Identifiant de clé dans le format (`v2.<kid>.`) pour la rotation de `SHARE_TOKEN_KEY`.
- Test de frontière du chiffrement (`share-token-crypto`) remplacé par une règle eslint.
- Limite de création/régénération de liens par workspace (count sous `lockList`) et purge des liens révoqués anciens.
- Marqueur déclaratif `returnsSecret: true` refusé par `prepareAction` hors canal web.
- Test d'isolation `revealShareLink` A→B via `invokeAction` dans `src/modules/actions/isolation.test.ts`.
- Verrou des actions de partage par liste fermée plutôt que par regex de nom.
- Si la palette liste un jour le registre, exclure les actions qui renvoient le jeton.
- Test d'isolation « userA insère avec l'id du lien de B → 23505 ».
- `workspace_id` dans l'AAD du chiffrement (format `v2`).
- Verrou refusant `revealShareLink`, `createShareLink` et `regenerateShareLink` dans tout autre fichier `actions.ts`.
- `readActiveShareLink` à filtrer sur `list_id` dès qu'il y a plusieurs listes.
- Lectures invitées (GET) sans limite par IP : règle de pare-feu Vercel GET + POST sur `/l/*` (geste de la tâche 35).
- Frein de cochage invité par instance (mémoire du processus, non partagé entre instances) : même ticket que ci-dessus.
- Vérifier à la tâche 34 : origine des Server Actions invitées contrôlée, et rien au-delà de `id`, `label`, `aisleKey`, `checkedAt`, `addedByGuest` ne passe dans les props du composant client.
- Vérifier à la tâche 33 que le jeton ne passe dans aucun log ni aucune URL.
- (noté dans gotchas.md, 2026-11-29) Piège : le `notFound()` d'un `layout.tsx` n'est pas attrapé par un `not-found.tsx` voisin dans cette app (shell d'erreur vide, mesuré sur `next start`) → garde 404 dans la page, sans `loading.tsx` sur la route (verrou : `src/app/l/[token]/no-loading.test.ts`).
- (noté dans gotchas.md, 2026-11-29) Piège : `ALTER ROLE … NOSUPERUSER` est refusé « permission denied to alter role » (42501) au propriétaire Neon (non superuser), même sur un rôle qu'il vient de créer → 0013 corrigée en place (fichier jamais appliqué) : `ALTER ROLE app_guest NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION` plus une exception si le rôle existant est superuser ou BYPASSRLS ou membre d'un autre rôle. `drizzle-kit migrate` n'affiche aucune erreur en cas d'échec (exit 1 seul) → avant tout `db:migrate`, rejouer les instructions en transaction annulée sur la base visée (script hors dépôt, split sur `--> statement-breakpoint`) : 40 instructions de 0012-0014 rejouées, aucun autre échec. 0012-0014 appliquées sur `dev` le 2026-11-29 (exception d'Antoine, hôte vérifié) ; `test` et production intactes. e2e : confirmation Révoquer/Régénérer = second dialogue au titre propre (localisateur du spec corrigé), un échec de nettoyage laisse un lien actif qui fait échouer le test suivant (pas de « Créer un lien »).

- Critique (2026-11-30) : P1 « Moyenne » tronqué en « Moye… » à 390 px (formulaire Wishlist, priorités sur une ligne) ; P1 titre de la page invitée resté en anglais (nom de liste rendu tel quel, `src/app/l/[token]/page.tsx`) ; P2 formulaires Wishlist et Bucket toujours ouverts (idée : bouton rond et feuille comme Courses) ; P2 bouton « Catégories » sur sa propre ligne ; P3 date Bucket en `mm/dd/yyyy`. Hors critique : « Annuler » après suppression n'efface rien si la page se ferme avant 5 s ; colonne vide d'environ 350 px à 1440 px.
- Lien de repli `<a href>` si JS absent sur la connexion vers la Wishlist (texte i18n), optionnel.

## Terminé

<!-- scribe déplace ici les tâches cochées avec la date. -->
- Chaîne d'approvisionnement : poser `minimumReleaseAge: 20160` (14 jours) dans `pnpm-workspace.yaml`, puis retirer l'override `ws: 8.23.0` quand la 8.23.1 (publiée le 2026-11-27) aura 14 jours.
- `rotateChannel` à faire renvoyer l'ancien `channel_id` (lecture FOR UPDATE sous `lockList`) plutôt que de le lire avant l'action hors verrou (`channelBeforeWrite` : deux régénérations concurrentes).
- Plafond de publications par canal ou regroupement des `rev` si la facture Ably bouge.
- Restreindre les capabilities des clés Ably à `prod:shopping:*` / `preview:shopping:*` et `dev:shopping:*` (à vérifier par Antoine dans la console, sans afficher de clé).
- Préciser ADR-011 (ligne 51) : l'invité révoqué ne reçoit que le signal de révocation, le canal tourne. (fait 2026-11-29)
- Frein global des jetons invités (avec la règle de pare-feu de la tâche 35).
- 2026-11-29 : PR B, tâches 19 à 32 et 34 cochées (commits `0ae123e` à `313c0d4`). Tâche 21 livrée dans `0014` (`88fd5f8`). Preuve CI éphémère pendante : aucune vue verte à ce jour.
- 2026-11-29 : tâche 33 codée (`f1868f7`), essai QR iPhone ouvert. Tâches 18 (`DATABASE_GUEST_URL` non posée) et 35 (pare-feu, e2e du partage, QA) ouvertes.
- 2026-11-29 : ADR-011 précisé ; runbook `docs/runbooks/partage-liste.md` (geste post-fusion, pare-feu, essais iPhone).
- 2026-11-30 : PR B (#21) et PR C (#25, `8d8db60`) fusionnées. Tâches 36 à 49 cochées en place (CI de `main` verte après #28, run 46450818558 ; e2e `listes-envies` verts sur `next start`). Tâches 18 et 35 toujours ouvertes.
- 2026-11-30 : PR #27 (`fix/listes-e2e`) : retour de connexion par rechargement complet (`location.replace`), e2e des Courses et des envies stabilisés. Ouverte, à fusionner par Antoine.
