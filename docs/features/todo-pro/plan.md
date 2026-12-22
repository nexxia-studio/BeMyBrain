# Plan — To-do Pro, tranche 1 : clients, catégories par espace et saisie rapide

**Spec** : `spec.md` (validée par le CTO le 2026-12-02) · **Branches** : `todo-pro-a` (PR A), `todo-pro-b` (PR B, partie de `main` après la fusion de A) · **Créé le** : 2026-12-02 · **Ticket** : BRAIN-109, fermé par la PR B seulement

<!-- Une tâche = 1–2 h max, un seul implementer, un seul commit. Si une tâche dépasse, découpe-la. -->
<!-- [security] obligatoire si la tâche touche une migration (`drizzle/`), la RLS ou une policy (`src/db/`), l'auth ou la session, une action du registre (`src/modules/actions/` ou une action déclarée par `defineAction`), une action serveur qui écrit, ou les paiements. Tâche relue seule, puis security-auditor après le reviewer. -->

## Livraison en deux PR (spec, « Livraison »)
- **PR A — tâches 1 à 21** : modèle, modules, registre, Réglages Clients et Catégories, pastilles Client et Catégorie (ajout rapide et détail), filtres, légendes. Branche `todo-pro-a`. Sa description dit « Refs BRAIN-109 », jamais « Closes » : la fusion de A ne ferme pas le ticket.
- **PR B — tâches 22 à 30** : `quick-syntax.ts`, syntaxe dans l'ajout rapide et la palette, puces récentes, « Par client ». Branche `todo-pro-b`, partie de `main` après la fusion de A. Sa description ferme BRAIN-109.
- Chaque PR est validée sur iPhone par Antoine avant sa fusion.
- Migrations : `0018` et `0019`, toutes deux dans la PR A. Si une autre PR fusionne une migration avant, renuméroter par `pnpm db:generate` avant la fusion.
- 2026-12-21 : renumérotées 0017→0018 et 0018→0019 après la fusion de #44 (BRAIN-106, `0017_wishlist_brand`). Régénérées par `pnpm db:generate` en deux temps, ajouts à la main recopiés à l identique (seuls le numéro et l en-tête changent). `dev` et la preview Neon de la PR remises à niveau.

## Règles communes à toutes les tâches
- TDD : le test d'abord, rouge, puis le code (skill `test-driven-development`). Pendant une tâche, tests ciblés seulement (`pnpm vitest run <fichier>`, e2e du fichier concerné). La suite complète (`pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm e2e`) tourne une seule fois, avant chaque PR. `pnpm lint` est rouge à cause de `qa-screenshots/` (gotcha) : supprimer ce dossier avant, et le dire dans le rapport.
- **Migrations** :
  - Additives et rétrocompatibles : l'ancien code doit tourner sur le nouveau schéma (`.claude/rules/neon.md`).
  - Générées par `pnpm db:generate` ; GRANT, colonnes générées et contraintes que Drizzle n'exprime pas sont complétés à la main dans le fichier, comme 0006 et 0016.
  - **Aucun `pnpm db:migrate:test` ni `pnpm db:migrate` avant la fusion de la PR A** (gotcha, mémoire `no-migration-on-test-before-merge`). La migration se prouve sur la base éphémère du job « Tests » de la CI. En local, les tests de base qui l'exigent restent rouges jusqu'à la CI, et le rapport le dit.
  - Seule exception, la tâche 1 : instructions rejouées en transaction annulée, sans rien laisser sur `test`.
- RLS : `ENABLE ROW LEVEL SECURITY` dans la migration qui crée la table, une policy par verbe, GRANT par colonne, index sur chaque FK. Ordre : tables, puis fonctions, puis policies (gotcha). Test d'isolation à deux workspaces par module ; helpers dans `tests/factories/`, jamais importés par le code de prod.
- Test de FK entre espaces : fixtures **du même côté** et témoin positif (gotcha « FK vert pour une mauvaise raison »).
- Tests de base en CI : quelques appels par `it`, découpés par famille d'actions et par workspace visé ; ne jamais monter le délai (gotcha « base éphémère cinq fois plus lente »).
- Aucune lecture ni écriture de base hors des fonctions de `src/modules/<module>/`. Lectures dans `queries.ts` (ADR-004), actions déclarées par `defineAction` (ADR-009), `workspaceId` toujours issu de la session.
- Zod reste côté serveur. `src/modules/core/name-key.ts` et tout ce qu'importe un composant client sont sans zod (gotcha CSP `eval`).
- Aucun texte en dur : tout passe par `messages/{fr,en}.json` (ADR-007), et les tests `tests/i18n/` restent verts. Tutoiement ; pas de « faites » (gotcha du registre i18n).
- **Aucun nom de client ni de catégorie** dans un message d'erreur serveur, un journal ou Sentry. Seulement des codes et des identifiants (spec, « Registre d'actions »).
- Mobile d'abord (390 px), zones tactiles ≥ 44 px (ADR-008). Composants et tokens de DESIGN.md seulement. Relire `docs/gotchas.md` avant chaque tâche d'écran : clavier iOS et champ relais, `finalFocus` de Base UI, `cn` et tailles, menus ancrés, `role="status"` de Base UI.
- **Aucune nouvelle dépendance.** Normalisation par `String.prototype.normalize`, menus avec les composants Base UI déjà présents.
- Aucun secret affiché : la sortie des commandes qui touchent une base est masquée par `sed` ; jamais d'URL, d'hôte `ep-` ni de mot de passe dans une sortie, un commit ou un test (mémoire `no-secret-output`). Les erreurs brutes du pilote ne s'affichent jamais : assertions sur `errorTag`.
- Commits de chemins précis (`git add -- <fichiers>` puis `git commit -- <fichiers>`), jamais `git commit -a`. Crochets de chemin : `':(literal)…'`. Messages en français. Push libre sur la branche de la PR ; `main` et fusion sur accord.
- Processus d'arrière-plan fermés en fin de tâche : attendre par PID, jamais `pgrep -f`.
- **e2e** :
  - Chaque test crée et nettoie ses propres clients, catégories et tâches.
  - Chaque nom porte un suffixe unique par exécution, via le helper de la tâche 19.
  - Aucun `retries` ni `test.fixme` nouveau, aucune dépendance à l'ordre des tests ni aux catégories de départ du compte.
  - Lancement : `--workers=1`, `--project=desktop --project=mobile`, puis `--project=langue --no-deps`, sur `next start` et un port libre ; jamais de build pendant un dev actif.
  - Chaque nouveau fichier e2e entre dans `scripts/ci/e2e-parts.json`, sinon `e2e-parts.test.ts` échoue.

## Gestes d'Antoine
- Tâche 1 : aucun. Elle lit `DATABASE_TEST_URL` de `.env` (rôle propriétaire de `test`), et l'hôte est vérifié avant, sans l'afficher.
- Après la fusion de la PR A : `pnpm db:migrate:test` (à la main d'Antoine, hôte vérifié), puis `pnpm db:migrate` sur `dev` (gotcha « e2e qui surveillent la console »). En production, la migration passe par la CI (ADR-010) ; le seed est lancé en production par `migrate-production.yml` (`pnpm db:seed`) : les catégories de départ de Nexxia et de Trustup sont créées à la fusion, sans geste (décision CTO du 2026-12-03, qui remplace la décision Q1). Le bouton de l'écran vide ne sert plus qu'à un espace vidé ou à un nouveau compte.
- 2026-12-07 : `dev` a reçu 0018 et 0019 **avant la fusion** de la PR A (`pnpm db:migrate`, exception ponctuelle autorisée par Antoine pour jouer la critique et le `/qa` en local ; hôte comparé à celui de la branche `dev` sans l'afficher, 19 migrations ensuite, tables `clients`, `task_categories` et colonne `tasks.client_id` vérifiées). Le geste « `pnpm db:migrate` sur `dev` » d'après fusion n'est donc plus à faire pour 0018 et 0019. Ne fait pas jurisprudence. **0018 et 0019 sont figées** : toute correction de schéma passe par une nouvelle migration. `test` et la production n'ont pas été touchées.
- Validation iPhone avant la fusion de chaque PR, sur la preview.

## Blocs de relecture
- **PR A** :
  - Tâches 3 et 4 (migrations) une par une, `[security]`.
  - Tâches 5 à 11 une par une, `[security]`.
  - Bloc A1 : tâches 1, 2 et 12 (pur et seed).
  - Bloc A2 : tâches 13 à 18 (écrans).
  - Bloc A3 : tâches 19 et 20 (e2e).
  - Tâche 21 : critique et suite complète.
- **PR B** :
  - Bloc B1 : tâches 22 et 23 (pur et parité).
  - Tâche 24 (test de non-régression, sans `[security]`) avec le bloc B1.
  - Bloc B2 : tâches 25 à 27.
  - Tâche 28 seule, `[security]`.
  - Tâches 29 et 30 ensemble.
- `security-auditor` après le reviewer de chaque tâche `[security]`. Pas d'audit de clôture.
- `/impeccable critique` avant chaque PR, après l'anti-slop.

---

# PR A — Modèle, gestion, sélecteurs (branche `todo-pro-a`)

## Tâches

- [x] **1. Prouver la colonne générée `name_key` sur la branche Neon `test`**
  - Fichiers :
    - `scripts/probe-name-key.mts` (temporaire, supprimé à la fin de la tâche et jamais committé ; ou dans le scratchpad) ;
    - `docs/features/todo-pro/spec.md` (section `clients`, colonne `name_key`) ;
    - ce plan (note sous la tâche).
  - Démarche, dans une seule transaction **annulée** (`BEGIN … ROLLBACK`), avec la connexion propriétaire de `test` (hôte comparé à celui de `test` avant toute instruction, sans l'afficher) :
    1. Créer une table temporaire avec la colonne `name text`, puis la colonne générée `lower(regexp_replace(normalize(name, NFD), '[\u0300-\u036f]', '', 'g')) STORED`.
    2. Écrire `normalize` sans préfixe `pg_catalog.` (gotcha 0015). Le motif `[\u0300-\u036f]` passe par un littéral `E'…'` ou par `U&'…'` ; noter la forme qui marche.
    3. Y créer l'unique `(name_key)`.
    4. Insérer la liste fixe de la spec (« Comparaison SQL et JS ») et lire les clés.
    5. Vérifier `provolatile` de `normalize` dans `pg_proc`.
    6. `ROLLBACK`.
  - Test : aucun test committé ; c'est une preuve. La sortie gardée est la liste des clés obtenues : du texte d'essai, jamais d'URL.
  - Fini quand, selon le résultat :
    - **acceptée** : la spec dit « prouvé le 2026-12-0x sur `test`, forme exacte : … », et la liste des clés est notée ici pour la tâche 23 ;
    - **refusée** (fonction non IMMUTABLE ou autre erreur) : la spec passe au repli (`name_key text NOT NULL` écrite par la mutation, CHECK `name_key = lower(name_key)`, test de mutation qui la contrôle), le message d'erreur est noté ici (code SQLSTATE seulement), et les tâches 3, 5 et 7 en tiennent compte.
    - Dans les deux cas, rien ne reste sur `test` : une requête sur le catalogue montre qu'aucune table d'essai n'existe.
  - **Résultat (2026-12-02) : acceptée, forme exacte.** `lower(regexp_replace(normalize(name, NFD), '[\u0300-\u036f]', '', 'g'))`, littéral simple, colonne générée STORED + unique : accepté ; `provolatile = i` pour `normalize`, `lower` et `regexp_replace`. Aucune table d'essai après le `ROLLBACK` (catalogue vérifié). Les tâches 3, 5 et 7 gardent la colonne générée.
  - Clés obtenues (à reprendre telles quelles dans la liste fixe des tâches 2 et 23) :
    - `Gemology` → `gemology` ; `gémology` et `GÉMOLOGY` → même clé (unique refusé, 23505) ;
    - `Éléonore` → `eleonore` ; `Façade` → `facade` ; `Ñandú` → `nandu` ; `école` (e + U+0301) → `ecole` ;
    - `Straße` → `straße` ; `Ægir` → `ægir` ; `Œuvre` → `œuvre` ; `ﬁne` (ligature) → `ﬁne` (inchangés, pas de décomposition NFD) ;
    - `Café ☕` → `cafe ☕` ; `İstanbul` → `istanbul` (NFD, retrait, puis minuscules : l'ordre compte, `toLowerCase` d'abord donnerait `i̇`) ;
    - `  Modifs   site  ` → `  modifs   site  ` (espaces conservés : la clé ne trim pas, le nom est nettoyé en amont) ;
    - `HElo Cosmetics` → `helo cosmetics` ; `Ouate` → `ouate` ; `Ouate France` → `ouate france`.

- [ ] **2. Fonction de comparaison partagée `src/modules/core/name-key.ts`**
  - Fichiers : `src/modules/core/name-key.ts`, `src/modules/core/name-key.test.ts`.
  - Contenu, pur, sans zod ni React, utilisable côté client :
    - `nameKey(value)` : NFD, retrait de U+0300 à U+036F, minuscules ; même règle que la colonne de la tâche 1. Le résultat noté à la tâche 1 fixe les cas limites (ß, æ, œ, émoji).
    - `compactKey(value)` : `nameKey` sans espaces ni ponctuation.
    - `matchName(query, name)` : renvoie `exact`, `prefix` (préfixe du nom entier, d'un de ses mots ou de sa forme compacte) ou `null`.
    - `rankMatches(query, items, recentIds)` : exacte, puis récents, puis ordre alphabétique (`localeCompare` en `fr`).
  - Test à écrire d'abord : `name-key.test.ts` :
    - « @Gémology, GEMO, gemology trouvent Gemology » ;
    - « helocosm et cosm trouvent HElo Cosmetics » ;
    - « modifssite trouve Modifs site » ;
    - « Ouate est exacte et préfixe de Ouate France » ;
    - liste fixe de la spec : résultats figés égaux à ceux de la tâche 1 ;
    - « aucun import de zod » (lecture du fichier, comme `sides.ts`).
  - Fini quand : tests verts ; le fichier est importable par un composant client.

- [ ] **3. Migration 0018 : `clients`, `task_categories`, unique de `contexts`** [security]
  - Fichiers :
    - `src/db/schema/clients.ts` (`clients`, `taskCategories`) ;
    - `src/db/schema/core.ts` (unique `contexts_workspace_id_unique` sur `(workspace_id, id)`) ;
    - `src/db/schema/index.ts` (export) ;
    - `drizzle/0018_clients_task_categories.sql` (généré, complété à la main : colonne générée ou repli de la tâche 1, `context_kind` sans droit d'écriture, GRANT par colonne, triggers `app.set_updated_at`) ;
    - `tests/factories/sweep-fixtures.ts` (`DELETE_ORDER` : `clients` avec les marques d'abord, puis `task_categories`, après `tasks`) ;
    - `tests/db/delete-order-sweep.test.ts` si besoin.
  - Test à écrire d'abord : `tests/db/migration-0018.test.ts`, connexion `app_backend`, plus la connexion propriétaire pour le SQL direct :
    - « client dans un espace Privé refusé (FK) » ;
    - « marque d'un autre espace que son parent refusée » ;
    - « parent_id = id refusé » ;
    - « Gemology puis gémology refusé (unique name_key) » ;
    - « SEO dans Nexxia et dans Trustup permis, deux SEO dans Nexxia refusés » ;
    - « DELETE sur clients et task_categories : 42501 » ;
    - « UPDATE de context_id, context_kind ou name_key refusé » ;
    - « passer en Privé un espace qui a des clients : refusé » ;
    - « supprimer un espace qui a des clients ou des catégories : refusé » ;
    - « marque d'une marque passe en SQL direct (limite assumée, client_depth tenu par la mutation) ».
  - Test : `tests/db/isolation-clients.test.ts` : « B ne lit ni n'écrit aucun client ni aucune catégorie de A ».
  - Fini quand : migration générée et complétée, tests écrits ; verts sur la base éphémère de la CI (pas de `db:migrate:test`). En local, le rapport liste les tests rouges faute de migration.
  - **Fait (2026-12-02)** : `b21fd8a` + corrections de relecture `b9b0ae5`. Relue seule, `security-auditor` : sûr.
  - Notes pour la suite :
    - `src/db/schema/index.ts` n'existe pas (drizzle lit `src/db/schema/*`) : rien à exporter.
    - `DELETE_ORDER` : une seule requête par table (le NO ACTION se vérifie en fin d'instruction), pas de passage « marques d'abord ».
    - Nettoyage des tests : `deleteClientsFixture` (`tests/factories/clients.ts`) à appeler avant `deleteCoreFixture`, car `deleteCoreFixture` ne connaît pas encore les nouvelles tables (sinon 42P01 sur tous les tests de base tant que la migration n'est pas sur `test`). La tâche 4 le règle pour les tâches liées.
    - Tâches 5 et 7 : une 23505 sur les uniques `name_key` porte la clé dans son `detail` ; la traduire en code fixe (`client_name_taken`…), sans renvoyer ni journaliser le `detail`.
    - Test d'isolation manquant à ajouter avec le module `clients` (tâche 5) : B ne rattache pas un client à un parent de A (`parent_id`, FK composite, `FOREIGN_KEY_VIOLATION`).

- [ ] **4. Migration 0019 : `tasks.client_id` et `tasks.category_id`** [security]
  - Fichiers :
    - `src/db/schema/tasks.ts` ;
    - `drizzle/0019_tasks_client_category.sql` (généré, complété à la main : FK composites `tasks_client_fk` et `tasks_category_fk` sur `(workspace_id, …, context_id)`, CHECK `tasks_client_context_check` et `tasks_category_context_check`, index partiels, `GRANT INSERT, UPDATE (client_id, category_id)`).
  - Test à écrire d'abord : `tests/db/migration-0019.test.ts` :
    - « tâche Nexxia avec un client Trustup refusée (FK) », avec un témoin positif : même espace, fixtures pro des deux côtés ;
    - même chose pour la catégorie ;
    - « client_id avec context_id NULL refusé (CHECK) », même chose pour `category_id` ;
    - « client ou catégorie d'un autre workspace refusés » ;
    - « l'ancien code (insertion sans client ni catégorie) passe ».
  - Fini quand : comme la tâche 3.
  - **Fait (2026-12-02)** : migration `0019_tasks_client_category.sql`. Instructions de 0018 et 0019 rejouées en transaction annulée sur `test` : FK et CHECK refusent comme prévu (23503, 23514), témoins positifs et « ancien code » passent, rien ne reste sur `test` (catalogue vérifié).
  - Notes pour la suite :
    - Nettoyage des tests qui posent un client ou une catégorie sur une tâche : tâches d'abord (`delete from tasks`), puis `deleteClientsFixture`, puis `deleteCoreFixture` (voir `tests/db/migration-0019.test.ts`). `deleteCoreFixture` n'a pas été modifiée : y supprimer `clients` et `task_categories` rendrait tous les tests de base rouges (42P01) tant que 0018 n'est pas sur `test`. À intégrer après la fusion.
    - Effet de bord voulu : supprimer un espace dont une tâche porte un client ou une catégorie est refusé (SET NULL de `context_id` contre les CHECK).
    - Pour les tâches 5 à 11 : la base accepte de rattacher une tâche à un client/catégorie archivé, le refus se fait dans le module ; les 23503/23514 sont traduits en erreurs métier sans message Postgres ; l'Instant Rollback vers l'ancien code ne peut pas déplacer d'espace une tâche qui porte un client (23503), cas habituel d'une donnée créée par la nouvelle version.

- [ ] **5. Module `clients` : lecture, création, renommage** [security]
  - Fichiers : `src/modules/clients/{queries,mutations,schemas,errors}.ts` et leurs tests ; `src/modules/core/clean-text.ts` réutilisé pour le nettoyage des noms (1 à 80).
  - Fonctions :
    - `listClients(workspaceId, { contextId?, includeArchived?, query? })` : `parentName` et `brandCount` compris, recherche par `matchName` ;
    - `getClientByName` : nom exact, `nameKey`, archivés compris pour l'erreur ;
    - `createClient` : espace pro, parent facultatif du même espace et sans parent ;
    - `renameClient`.
  - Erreurs :
    - `client_name_taken`, avec `archived` et `id` quand le nom est pris par un client archivé, sans le nom ;
    - `client_context_mismatch`, `client_not_found`, `client_depth` (parent qui a lui-même un parent).
  - Test à écrire d'abord : `src/modules/clients/mutations.test.ts` et `queries.test.ts` :
    - « créer HElo Cosmetics puis Gemology sous lui » ;
    - « Gemology archivé puis créer gemology → name_taken avec archived et id » ;
    - « parent d'un autre espace → client_context_mismatch » ;
    - « marque d'une marque → client_depth » ;
    - « liste groupée avec brandCount » ;
    - « le message d'erreur ne contient pas le nom reçu ».
  - Test : `src/modules/clients/isolation.test.ts`, deux workspaces.
  - Fini quand : tests verts sur la CI ; aucune lecture hors `queries.ts`.

- [ ] **6. Module `clients` : parent, archivage, récents** [security]
  - Fichiers : `src/modules/clients/{queries,mutations}.ts` et leurs tests.
  - Fonctions :
    - `setClientParent` :
      - refuse un client qui a des marques (`client_depth`) ;
      - refuse un parent d'un autre espace (`client_context_mismatch`) ;
      - accepte `null` (détacher) ;
    - `archiveClient` : parent et marques actives, même horodatage ;
    - `unarchiveClient` : marques au même horodatage seulement ; une marque dont le parent est archivé est refusée (`client_parent_archived`) ;
    - `listRecentClients` : 5 au plus, d'après `max(created_at)` des tâches actives, sans les archivés.
  - Test à écrire d'abord :
    - « archiver HElo archive ses trois marques ; désarchiver les rend, sauf Ouate archivée avant » ;
    - « désarchiver Gemology seule, parent archivé → client_parent_archived » ;
    - « récents : ordre par dernière tâche, tâche à la corbeille ignorée, archivé exclu, plafond 5 ».
  - Fini quand : tests verts sur la CI.

- [ ] **7. Catégories de tâches dans `src/modules/tasks/`** [security]
  - Fichiers : `src/modules/tasks/categories.ts` (mutations), `src/modules/tasks/queries.ts` (`listTaskCategories`), `src/modules/tasks/starter-categories.ts`, `errors.ts`, tests.
  - Fonctions :
    - `listTaskCategories(contextId?)` : ordre par `position`, archivées en option ;
    - `saveTaskCategory` : création en fin de liste, ou renommage ; noms de 1 à 40 ;
    - `moveTaskCategory(up|down)` : échange de positions, sous verrou de ligne ;
    - `archiveTaskCategory`, `unarchiveTaskCategory` ;
    - `createStarterCategories(workspaceId, contextId, tx)` : liste choisie par `nameKey` du nom d'espace ; ne fait rien si l'espace a déjà une catégorie, archivée comprise ; `no_starter_categories` pour un autre espace pro.
  - Erreurs : `category_name_taken` (avec `archived` et `id`), `category_private_context`, `category_not_found`.
  - **Aucun import de `server-only`** dans `starter-categories.ts` ni dans ce qu'il importe (il est chargé par le seed via `tsx`).
  - Test à écrire d'abord :
    - « Nexxia vide → SEO, Modifs site, Développement, Support, Admin dans l'ordre » ;
    - « second appel : rien » ;
    - « catégorie renommée puis appel : rien » ;
    - « espace pro « Autre » → no_starter_categories » ;
    - « espace Privé → category_private_context » ;
    - « Monter la première : sans effet » ;
    - « isolation deux workspaces ».
  - Fini quand : tests verts sur la CI.

- [x] **8. Tâches : client et catégorie en écriture** [security]
  - Fichiers : `src/modules/tasks/mutations.ts`, `schemas.ts`, `errors.ts`, `mutations-client.test.ts` (nouveau fichier, découpé par cas pour la CI).
  - `createTask` et `updateTask` acceptent `clientId`/`categoryId` ; la résolution par nom se fait dans les actions, tâche 10. Règles :
    - un client fixe le côté pro et l'espace du client ; `context` différent → `client_context_mismatch` ;
    - un client d'un autre espace en mise à jour : tâche et sous-tâches changent d'espace et de client, et la catégorie est vidée partout, en une instruction (`WHERE id = $1 OR parent_id = $1`) ; retour `categoryCleared: true` ;
    - changer l'espace sans client ni catégorie fournis : les deux sont vidés, parente et sous-tâches ;
    - une sous-tâche hérite du client de sa parente ; `client` sur une sous-tâche → `subtask_follows_parent` ; pas d'héritage de catégorie (Q5) ;
    - `setParent` donne le client de la parente, et vide la catégorie si l'espace change ;
    - un client ou une catégorie archivés → `client_archived`, `category_archived` ;
    - le verrou d'ordre (`lockBoardOrder`) est pris en premier pour toute écriture de plusieurs lignes (gotcha).
  - Test à écrire d'abord, avec les cas du critère d'acceptation « tâche Nexxia SEO avec deux sous-tâches, client Trustup » :
    - « espace, client et sous-tâches suivent, catégories vidées, categoryCleared » ;
    - « avec context Nexxia → mismatch, rien ne change » ;
    - « sous-tâche créée sous une parente Gemology → client Gemology » ;
    - « changer l'espace d'une parente → client et catégories vidés partout ».
  - Fini quand : tests verts sur la CI.
  - Notes pour la suite : `updateTask` renvoie `TaskDetail & { categoryCleared?: true }` (présent seulement si une catégorie a été vidée par un client d'un autre espace) ; `clientId`/`categoryId` (uuid) acceptés par `createTask` et `updateTask`, la résolution par nom reste à la tâche 10 ; nouveaux codes de `TaskErrorCode` : `client_not_found`, `client_archived`, `client_context_mismatch`, `category_archived`, `category_context_mismatch` (messages et traductions déjà posés). Les erreurs 23503/23514 des contraintes `tasks_client_*` et `tasks_category_*` sont traduites en `client_context_mismatch` / `category_context_mismatch`. Tests de base rouges en local (42P01) : seule la CI les exécute. Correction de relecture : le registre n'expose PAS `clientId`/`categoryId` (uuid) : `createTaskActionSchema` et `updateTaskActionSchema` (`schemas.ts`) les retirent par `.omit` sur l'objet avant les `.refine` ; à la tâche 10, les remplacer par `client` et `category` (noms) et supprimer ces `.omit`.

- [ ] **9. Tâches : client et catégorie en lecture et en filtre** [security]
  - Fichiers : `src/modules/tasks/queries.ts`, `view.ts`, `queries-client.test.ts`.
  - Lecture : chaque tâche lue (liste, tableau, détail, `listDueToday`, tuiles) porte `client { id, name, parentName }` et `category { id, name }`.
  - Filtres :
    - `clientId` : un parent inclut ses marques ;
    - `categoryId` ;
    - `"none"` pour les deux : sans client, sans catégorie.
  - Un identifiant de filtre introuvable, archivé ou d'un autre espace que le filtre d'espace est ignoré, sans erreur (spec, filtres).
  - Test à écrire d'abord :
    - « filtre HElo → tâches du parent et des trois marques » ;
    - « filtre Gemology → elle seule » ;
    - « none → sans client » ;
    - « id d'un autre workspace → ignoré, rien de B » ;
    - « tâche à la corbeille jamais lue » (verrou existant).
  - Fini quand : tests verts sur la CI.
  - Notes pour la suite : champ `archived` ajouté à `client` (hors spec : c'est l'affichage « (archivé) » de la spec, l. 187, à exposer à la tâche 10) ; `view.ts` non touché. Filtres `clientId`/`categoryId` retirés du registre par `.omit` (`tasks.list`, `tasks.listBoard`) jusqu'à la tâche 10.

- [x] **10. Registre : actions `clients.*`, catégories, `tasks.*` étendues** [security]
  - Fichiers : `src/modules/clients/actions.ts`, `src/modules/tasks/actions.ts`, `src/modules/actions/registry.ts`, `messages/{fr,en}.json` (`actions.clients.*`, `actions.tasks.*Category*`, codes d'erreur).
  - Actions et canaux de la spec :
    - `clients.list`, `clients.listRecent` et `tasks.listCategories` : canaux `web` et `assistant` ;
    - toutes les écritures de clients et de catégories : canal `web` seulement ;
    - `tasks.create`, `tasks.update`, `tasks.list` et `tasks.listBoard` : `client` et `category` désignés par nom exact (`compactKey`, pas de préfixe), filtres par nom ou `"none"`.
  - Schémas :
    - `z.strictObject` ;
    - `.describe()` posé en dernier sur le schéma externe (gotcha zod 4).
  - Messages d'erreur anglais :
    - sans nom reçu ;
    - celui de `*_name_taken` archivé invite à `clients.unarchive` avec l'id.
  - Test à écrire d'abord : `src/modules/clients/actions.test.ts`, `src/modules/tasks/actions.test.ts` (étendu), `src/modules/actions/isolation.test.ts` (nouveaux cas, découpés par famille) :
    - « toToolDefinitions(assistant) contient les trois lectures, JSON Schema valide, description sur chaque champ, ni workspaceId, ni userId, ni origin » ;
    - « aucune écriture clients.* sur le canal assistant » ;
    - « tasks.create client: gemology → Pro, espace du client ; client: gemo → client_not_found » ;
    - « chaque nouveau code a un message anglais et une traduction FR/EN » ;
    - « session A n'atteint rien de B par aucune action nouvelle ».
  - Fini quand : tests verts sur la CI ; `tests/i18n/` vert.
  - **Fait (2026-12-02)**. Notes pour la suite :
    - Noms d'actions de la spec : `clients.update` (`id`, `name?`, `parent?` nom ou `null`), pas `clients.rename` / `clients.setParent`. Il range le parent AVANT le renommage (ordre des verrous parent puis marque) ; au moins un des deux, sinon `invalid_params`.
    - Catégories : `taskCategoryActions` (tableau à part dans `src/modules/tasks/actions.ts`, enregistré dans `registry.ts`), pour que `tasksActions` reste les 15 actions des deux canaux. Clients : `clientsActions` dans `src/modules/clients/actions.ts`.
    - Résolution par nom : `src/modules/tasks/resolve-refs.ts` (`resolveClient`, `resolveCategory`, filtres), `matchExactName` (`core/name-key.ts`) : clé exacte puis forme compacte, jamais un préfixe. Nom introuvable ou archivé en filtre = erreur (`client_not_found`, `client_archived`, `category_not_found`, `category_archived`), jamais ignoré. Un client d'un autre espace que le filtre d'espace → `client_context_mismatch`.
    - Nouveau code `context_required` (`TaskErrorCode`, `tasks.errors.context_required` FR/EN) : catégorie à chercher sans espace connu (tâche sans espace, ou même nom dans plusieurs espaces Pro).
    - Traductions d'erreurs des clients : `clients.errors.*` (messages FR/EN), clés = `ClientsErrorCode`. La Server Action `runAppAction` (`src/app/(app)/tasks/actions.ts`) ne renvoie que les codes de `TaskError` : la tâche 11 doit ajouter ceux de `ClientsError` pour les écrans.
    - Sorties : `clients.list` et `clients.listRecent` ajoutent `context` (nom d'espace) ; `tasks.listCategories` aussi ; `TaskCategoryRef` porte `archived`.
    - Espaces des nouvelles actions résolus par `findContextByLooseName` (casse, accents, forme compacte, `core/queries.ts`) ; `context` de `tasks.create/update/list` reste `findContextByName` (nom exact), inchangé.
    - Tests de base rouges en local (42P01) : `src/modules/actions/isolation.test.ts` (nouveaux cas), seule la CI les exécute.

- [ ] **11. Aucun nom dans les traces, et Server Actions web** [security]
  - Fichiers :
    - `src/app/(app)/settings/clients/actions.ts` et `src/app/(app)/settings/categories/actions.ts` : Server Actions qui appellent le registre, `requireSession` en première instruction (`tests/lint/server-actions.test.ts`) ;
    - `src/app/(app)/tasks/actions.ts` : passage de `client` et `category` ;
    - `src/modules/clients/traces.test.ts`.
  - Test à écrire d'abord :
    - « action en échec avec le nom repère « Zx9Repère » : ni le message renvoyé, ni les journaux (`console.*` espionnés), ni l'enveloppe Sentry (transport factice, DSN `*.sentry.io`, gotcha) ne le contiennent » ;
    - « Server Action sans session → redirection » (`actions.no-session.test.ts`, comme `settings/`).
  - Fini quand : tests verts ; `tests/lint/server-actions.test.ts` vert.

- [ ] **12. Seed : catégories de départ par la même fonction**
  - Fichiers : `scripts/seed.ts`, `scripts/seed.test.ts`.
  - Test à écrire d'abord : « le seed crée les 5 catégories de Nexxia et les 3 de Trustup ; relancé, il n'en crée aucune ; une catégorie renommée reste renommée » ; « le seed passe par createStarterCategories (aucune liste recopiée) ».
  - Fini quand : test vert ; `pnpm db:seed` ne charge pas `server-only` (lancement à sec en local sur `dev` **seulement après** la fusion de A et la migration de `dev` ; sinon, preuve par le test).

- [ ] **13. Écran Réglages > Clients (`/settings/clients`)**
  - Fichiers :
    - `src/app/(app)/settings/clients/page.tsx`, `loading.tsx`, `error.tsx` ;
    - `src/components/clients/{ClientList,ClientSheet,ClientForm}.tsx` ;
    - `src/app/(app)/settings/page.tsx` (section « To-do Pro ») ;
    - `messages/{fr,en}.json`.
  - Contenu :
    - une section par espace pro, ordre alphabétique, marques en retrait, nombre de tâches ouvertes en légende ;
    - « Ajouter un client » ;
    - feuille d'édition : nom, parent, Archiver ;
    - interrupteur « Archivés » ;
    - `*_name_taken` archivé → bouton « Désarchiver <nom> », qui prend le nom dans la liste chargée ;
    - états vide, chargement et erreur (`retry()`).
  - Test à écrire d'abord : `ClientList.test.tsx`, `ClientSheet.test.tsx` :
    - « marques sous leur parent » ;
    - « parent proposé : même espace, sans parent » ;
    - « name_taken archivé → Désarchiver Gemology » ;
    - « état vide avec Ajouter un client ».
  - Fini quand : tests verts ; capture 390 px dans le rapport.

- [ ] **14. Écran Réglages > Catégories (`/settings/categories`)**
  - Fichiers : `src/app/(app)/settings/categories/page.tsx`, `loading.tsx`, `error.tsx`, `src/components/clients/CategoryList.tsx`, `messages/{fr,en}.json`, `src/components/command-palette/commands.ts` (« Gérer les clients », « Gérer les catégories »).
  - Contenu :
    - segments par espace pro ;
    - ajouter, renommer ;
    - Monter / Descendre dans le menu de la ligne ;
    - archiver, et interrupteur « Archivées » ;
    - écran vide avec « Créer les catégories de départ » (Nexxia et Trustup seulement) et « Ajouter une catégorie ».
  - Test à écrire d'abord : `CategoryList.test.tsx`, `commands.test.ts` :
    - « Monter désactivé sur la première » ;
    - « bouton de départ absent pour un autre espace » ;
    - « commandes de palette vers les deux écrans ».
  - Fini quand : tests verts ; capture 390 px.

- [ ] **15. Pastilles Client et Catégorie dans l'ajout rapide**
  - Fichiers : `src/components/tasks/TaskQuickAddForm.tsx`, `src/components/tasks/ClientChip.tsx`, `CategoryChip.tsx` (sur le modèle de `TagsChip`), tests.
  - Contenu :
    - ordre des pastilles : Espace, Client, Catégorie, Date, Tags ;
    - menus ancrés au-dessus du tiroir, recherche par `matchName`/`rankMatches` ;
    - « Aucun » / « Aucune » ;
    - « Créer le client « … » » et « Créer la catégorie « … » » en bas, jamais en surbrillance par défaut ;
    - « Créer le client « … » » appelle `createClient` de `settings/clients/actions.ts` (codes de `ClientsError`, traduits par `clients.errors.*`), pas `runAppAction("clients.create")` (codes de tâches, `tasks.errors.*`) ; « Créer la catégorie » : `saveCategory` de `settings/categories/actions.ts` ;
    - choisir un client fixe le côté pro et son espace, avec le message « Tâche côté Pro · Nexxia » ;
    - un espace ou un client incompatible retire la catégorie, avec un message ;
    - pastille Client visible côté Privé (Q3) ;
    - après « Ajouter » : client et espace gardés, catégorie vidée (Q4) ;
    - clavier iOS : `finalFocus` explicite, rien qui retire le focus du relais (gotcha).
  - Test à écrire d'abord : `ClientChip.test.tsx`, `CategoryChip.test.tsx`, `TaskQuickAddForm.test.tsx` (étendu) :
    - « choisir Gemology côté Privé → Pro, Nexxia, message » ;
    - « catégorie Trustup puis client Nexxia → catégorie retirée, message » ;
    - « Créer n'est pas l'option active à l'ouverture » ;
    - « après ajout : client gardé, catégorie vidée ».
  - Fini quand : tests verts ; capture 390 px clavier ouvert (Playwright) dans le rapport.

- [ ] **16. Client et Catégorie dans le détail**
  - Fichiers : `src/components/tasks/TaskDetail.tsx`, `DetailField.tsx`, `use-task-update.ts`, tests.
  - Contenu :
    - champs après « Côté et espace », mêmes menus que la tâche 15 ;
    - sous-tâche : client en lecture seule, « Suit la tâche parente » ;
    - client ou catégorie archivés : « (archivé) » ;
    - `categoryCleared` ou espace changé : message « Catégorie retirée : elle appartient à … », nom de l'espace pris côté client.
  - Test à écrire d'abord : `TaskDetail.test.tsx` (étendu) :
    - « changer d'espace annonce le retrait » ;
    - « sous-tâche : pas de menu Client » ;
    - « Gemology (archivé) affiché, absent du menu ».
  - Fini quand : tests verts.

- [ ] **17. Légendes : ligne, carte, tuiles**
  - Fichiers : `src/components/tasks/TaskLegendItems.tsx`, `TaskRow.tsx`, `TaskCard.tsx`, `SideTodoTile.tsx`, `src/components/bento/TodayTile.tsx`, tests.
  - Contenu :
    - client après la pastille d'espace : marque seule, à l'encre ; catégorie en `text-muted-foreground` ;
    - ellipse, nom complet dans le libellé accessible ;
    - tuile « Aujourd'hui » en blanc plein (DESIGN.md § 5) ;
    - règle de la priorité accrochée intacte (`todo-kanban/spec.md`).
  - Test à écrire d'abord : `TaskCard.test.tsx`, `SideTodoTile.test.tsx` (étendus) :
    - « Gemology · SEO en légende » ;
    - « carte avec seulement une priorité : hauteur inchangée ».
  - Fini quand : tests verts ; `tests/design/tokens.test.ts` vert (thème clair intact).

- [ ] **18. Filtres client et catégorie (liste et tableau)**
  - Fichiers : `src/components/tasks/list-query.ts`, `src/components/tasks/ClientFilterMenu.tsx`, `CategoryFilterMenu.tsx`, `src/components/shell/PageHeader.tsx`, `src/app/(app)/tasks/(list)/page.tsx`, tests.
  - Contenu :
    - `?client=<id>&category=<id>` lus et écrits par le routeur seulement ; **jamais de lecture ni d'écriture des cookies de côté et d'espace** ;
    - menus côté Pro seulement ;
    - puces des filtres actifs sur mobile ;
    - un changement d'espace retire un filtre incompatible de l'adresse ;
    - vide filtré « Rien pour Gemology » ;
    - `filterInert` pendant le chargement (gotcha `PageHeader`).
  - Test à écrire d'abord : `list-query.test.ts`, `ClientFilterMenu.test.tsx` :
    - « adresse → filtres, cookies non touchés (`document.cookie` espionné) » ;
    - « id inconnu → aucun filtre » ;
    - « côté Privé → menus absents » ;
    - « Sans client proposé ».
  - Fini quand : tests verts.

- [ ] **19. Helper e2e et scénarios de gestion**
  - **Avant de commencer** : `git fetch origin` puis rebase sur `origin/main`. Si BRAIN-102 (kanban) est fusionné, reprendre ses helpers et sa manière de créer et nettoyer les données e2e.
  - Fichiers : `e2e/todo-pro.ts` (helper), `e2e/todo-pro-gestion.spec.ts`, `scripts/ci/e2e-parts.json`, `tests/factories/core.ts`.
  - **Décision CTO (2026-12-03)** : `deleteCoreFixture` apprend à nettoyer les clients et les catégories dans cette PR, pas après la fusion (il appelle `deleteClientsFixture` avant ses propres suppressions), avec un test.
  - Helper :
    - `uniqueName(base)` : suffixe `e2e-<id d'exécution>-<compteur>`, l'id venant de `GITHUB_RUN_ID` et de l'index de part, sinon de l'horodatage local ;
    - `createClient` et `createCategory` par l'écran ou par l'action ;
    - `cleanup()` : tâches à la corbeille, clients et catégories archivés, appelé en `afterEach`.
  - Scénarios (spec) : 1 (clients et marques), 8 (catégories d'un espace, sur des catégories créées par le test), 10 (archiver un parent), 11 (langue, écrans de gestion).
  - Test : le fichier e2e lui-même, sans `retries` ni `fixme`, `test.use({ locale: "fr-FR" })`.
  - Fini quand : vert deux fois de suite, en `--repeat-each=2` puis seul ; aucune donnée active restante (vérifié par une lecture en fin de fichier). Les clients et catégories archivés restent, c'est voulu.

- [ ] **20. Scénarios e2e des sélecteurs, des filtres et de l'espace**
  - Fichiers : `e2e/todo-pro-selecteurs.spec.ts`, `scripts/ci/e2e-parts.json`.
  - Scénarios :
    - 3 (sélecteurs) ;
    - 7, partie filtres liste et tableau (« Par client » en PR B) ;
    - 9 (changer d'espace) ;
    - critère « adresse filtrée ne change pas les cookies ».
  - Espace Trustup vide de tâches en fin de fichier.
  - Fini quand : comme la tâche 19 (aucune donnée active restante ; clients et catégories archivés conservés, c'est voulu).

- [ ] **21. Livraison de la PR A**
  - Anti-slop (`nexxia-design`) puis `/impeccable critique` : ajout rapide, filtres, deux écrans de gestion. Corrections dans des commits à part.
  - Suite complète une fois : `pnpm test`, `pnpm lint` (sans `qa-screenshots/`), `pnpm typecheck`, `pnpm e2e`, `pnpm test:build`.
  - `/qa todo-pro` sur les scénarios de la PR A : 1, 3, 7 (filtres), 8, 9, 10, 11.
  - La PR existe déjà (#37, brouillon). À la livraison : la passer en prête, titre « To-do Pro : clients et catégories » (sans numéro de ticket), description « Refs BRAIN-109 » (jamais « Closes »). Sur accord d'Antoine.
  - Fini quand : CI verte, `qa-report.md` écrit, validation iPhone d'Antoine sur la preview.

---

# PR B — Saisie rapide (branche `todo-pro-b`, partie de `main` après la fusion de A)

- [x] **22. `quick-syntax.ts` : découpe et résolution**
  - Fichiers : `src/modules/tasks/quick-syntax.ts`, `quick-syntax.test.ts`. Pur, sans zod ni React ; s'appuie sur `src/modules/core/name-key.ts`.
  - Contenu :
    - `parseQuickInput(text, caret)` rend les jetons (signe, texte, position, état `armed` ou `disarmed`), le titre restant et le jeton sous le curseur ;
    - `resolveToken(token, candidates, context)` rend `resolved`, `menu` (correspondances classées) ou `unresolved`.
  - Test à écrire d'abord : tous les critères « Syntaxe » de la spec :
    - « @gemology #seo Corriger les balises » ;
    - email, « C# », « #123 » restent du texte ;
    - « Ouate et Ouate France : pas de résolution automatique » ;
    - « second @ remplace » ;
    - « #seo sans espace → deux propositions avec espace » ;
    - « catégorie hors de l'espace du client non proposée » ;
    - « jeton désarmé reste désarmé tant qu'il n'est pas modifié ».
  - Fini quand : tests verts.

- [x] **23. Parité SQL et JS de `name_key`**
  - Fichiers : `tests/db/name-key-parity.test.ts`.
  - Test : pour chaque nom de la liste fixe (spec, « Comparaison SQL et JS »), `nameKey()` égale la valeur calculée par la base (colonne `name_key` d'un client créé puis archivé ; ou expression lue en `SELECT` sur la connexion `app_backend`).
  - Fini quand : vert sur la CI et en local (la migration est sur `test` après la fusion de A).

- [x] **24. Création depuis la saisie : test de non-régression**
  - **Décision du CTO (2026-12-02)** : pas de nouvelle Server Action. On réutilise celles de la tâche 11 (la création depuis les pastilles existe dès la tâche 15). La tâche devient un test de non-régression et perd sa marque `[security]` : aucune écriture neuve, aucun passage seul chez `security-auditor`.
  - Fichiers : tests seulement (les actions de la tâche 11 ne changent pas).
  - Test à écrire d'abord : « créer Lumen depuis l'ajout rapide → client créé dans Nexxia, jeton résolu » ; « sans session → redirection ».
  - Fini quand : tests verts.

- [x] **25. Syntaxe dans l'ajout rapide**
  - Fichiers : `src/components/tasks/TaskQuickAddForm.tsx`, `src/components/tasks/QuickSyntaxMenu.tsx`, `TokenChips.tsx`, tests.
  - Contenu :
    - menu sous le jeton : flèches, Entrée, Échap ;
    - puces en tête du champ, retrait par × ou Retour arrière ;
    - « Créer le client » avec la petite étape (espace, parent) ;
    - envoi bloqué sur un jeton armé non résolu, avec le message ;
    - Échap désarme (pointillé) ;
    - mêmes effets d'espace que la tâche 15.
  - Clavier iOS : le focus ne quitte jamais le champ titre pendant le menu (gotcha relais).
  - Test à écrire d'abord : `TaskQuickAddForm.test.tsx` (étendu) :
    - « @gemolgy Test puis Entrée → non créée, message ; Échap puis Entrée → créée avec le texte » ;
    - « Créer n'est jamais actif par défaut » ;
    - « @gem, Entrée → puce Gemology ».
  - Fini quand : tests verts ; essai sur iPhone noté par Antoine avant la PR.
  - **Fait côté code ; essai iPhone à faire par Antoine.** Écarts : ligne « Garder « … » comme texte » dans le menu, et en bouton sous le message de jeton non résolu (retour iPhone d'Antoine : pas d'Échap) ; menu dans le flux sous le champ, pas sous le jeton ; puces du champ tirées du brouillon (un client ou une catégorie choisis par pastille y figurent aussi). Réutilisable par la tâche 26 : `use-quick-refs.ts`, `quickContextId` et `withResolution` (`quick-add-refs.ts`).

- [x] **26. Syntaxe dans la palette**
  - Fichiers : `src/components/command-palette/CommandPalette.tsx`, `commands.ts`, tests.
  - Contenu :
    - « Ajouter la tâche « … » · Gemology · SEO » ;
    - jeton sous le curseur → lignes « Client · … » ou « Catégorie · … » ;
    - choisir une ligne résout le jeton et garde la palette ouverte ;
    - mêmes règles de non-résolution ;
    - origine `palette`.
  - `data-testid` pour la zone de message (gotcha `role="status"` de Base UI).
  - Test à écrire d'abord : `CommandPalette.test.tsx` :
    - « @origine #modifs Changer le bandeau → élément avec Origine · Modifs site » ;
    - « choisir une ligne client ne ferme pas la palette ».
  - Fini quand : tests verts.
  - **Fait.** Écarts : « #modifs » n'est qu'un début de « Modifs site », la ligne se choisit dans le menu (pas de résolution à l'espace) ; puces retirables en tête du champ de la palette ; ligne « Garder … comme texte » (bouton sous le message à l'envoi bloqué) ; sans correspondance, « Ajouter la tâche » passe en tête pour que « Créer » ne soit jamais en surbrillance. Tests dans `CommandPalette.test.tsx`.

- [x] **27. Puces des derniers clients**
  - Fichiers : `src/components/tasks/RecentClientChips.tsx`, `TaskQuickAddForm.tsx`, tests.
  - Contenu :
    - rangée défilante de 5 au plus, `min-h-11` ;
    - côté Pro seulement (Q3) ;
    - absente sans client ;
    - un tap pose le client, un second le retire.
  - Test à écrire d'abord :
    - « côté Privé → rangée absente » ;
    - « tap → client posé, second tap → retiré » ;
    - « aucun client → rien ».
  - Fini quand : tests verts.
  - **Fait côté code ; essai iPhone à faire par Antoine.** Écarts : rangée placée après le menu de syntaxe (le menu reste collé au champ) ; aucune hauteur réservée pendant la lecture (le tiroir grandit d'une rangée à l'arrivée des récents, rien sans client) ; récents relus après chaque ajout.

- [x] **28. Regroupement « Par client »** [security]
  - Marqué `[security]` : l'option est enregistrée par une action serveur qui écrit un cookie, sur le modèle des options du tableau (`src/lib/save-board-option.ts`, `board-option-cookie.ts`).
  - Fichiers :
    - `src/modules/tasks/view.ts` (fonction pure `groupTasksByClient`) ;
    - `src/components/tasks/TaskList.tsx` ;
    - `src/components/tasks/ClientGroupSwitch.tsx` ;
    - `src/lib/board-option-cookie.ts` et `save-board-option.ts` (nouvelle option) ;
    - tests.
  - Contenu :
    - sections par parent ou par client sans marque, par ordre alphabétique, « Sans client » en dernier ;
    - ordre interne de la liste ;
    - sections repliables, état non mémorisé ;
    - cookie posé au geste, puis par l'action (gotcha « cookie posé par une Server Action absent après rechargement ») ;
    - liste seulement, côté Pro seulement.
  - Test à écrire d'abord :
    - `view.test.ts` : « HElo rassemble ses marques », « Sans client en dernier », « sous-tâche avec échéance : client de sa parente » ;
    - `ClientGroupSwitch.test.tsx` : « rechargement garde l'état » ;
    - « valeur de cookie hors liste refusée par l'action ».
  - Fini quand : tests verts.
  - **Fait côté code.** Option `groupByClient` (cookie `bmb_list_group_by_client`, défaut éteint) ajoutée à la liste fermée de `setBoardOption` : aucune nouvelle action. Choix : les tâches fermées (« Terminées » allumé) restent dans la section de leur client, après les ouvertes ; le regroupement s'appuie sur le nom du client racine, unique dans le workspace.
  - Pour la tâche 29 : l'interrupteur est un `role="switch"` « Par client » ; chaque titre de section est un bouton (`aria-expanded`) dans un `h2`.

- [x] **29. Scénarios e2e de la saisie**
  - Fichiers : `e2e/todo-pro-saisie.spec.ts`, `scripts/ci/e2e-parts.json`, helper de la tâche 19.
  - Scénarios (spec) : 2 (syntaxe, mobile), 4 (client inconnu), 5 (créer depuis la saisie), 6 (palette), 7 (« Par client »).
  - Noms à suffixe unique ; le jeton tapé porte le suffixe compacté (ex. « @gemologye2e… »), ou le test choisit dans le menu.
  - Fini quand : vert deux fois de suite ; aucune donnée restante ; aucun `retries` ni `fixme`.
  - **Vert deux fois en local** après les corrections de la critique (11/11, `next start`, base `dev`, 2026-12-22). `todo-pro-gestion` et `todo-pro-selecteurs` rejoués : le contrôle final « espace Trustup vide » (mobile) a échoué une fois, puis 13/13 au rejeu ; cause non établie. `palette.spec` 2/2.

- [ ] **30. Livraison de la PR B**
  - Anti-slop puis `/impeccable critique` : ajout rapide avec syntaxe, palette, « Par client ».
  - Suite complète une fois. `/qa todo-pro` sur les scénarios de la PR B : 2, 4, 5, 6, 7.
  - PR « To-do Pro, saisie rapide », description « Closes BRAIN-109 ».
  - Fini quand : CI verte, `qa-report.md` complété, validation iPhone d'Antoine.

## Pièges à reporter au /handoff
<!-- Retirés de docs/gotchas.md dans la PR A (conflits répétés avec main). À recopier dans la PR docs du /handoff après la fusion. -->
- (To-do Pro) Filtre d'adresse `?client=none` : « none » est le littéral « Sans client » (et `?category=none` « Sans catégorie »), donc un client ou une catégorie nommé « none » ne se filtre pas par son nom depuis l'adresse (limite acceptée, décision CTO du 2026-12-03) → ne pas y chercher un bug ; les autres filtres passent par l'identifiant (uuid validé).
- Motif des parcours de langue (e2e qui changent la langue du compte, projet `langue`) dupliqué à 4 endroits → `playwright.config.ts` (`ACCOUNT_LOCALE_SPEC`), `.github/workflows/e2e.yml` (×2) et `scripts/ci/e2e-parts.test.ts` ; un nouveau fichier de langue oublié dans l'un d'eux tourne dans la mauvaise passe ou nulle part → les modifier ensemble.
- Nom de catégorie limité à 40 caractères (80 pour un client) → le suffixe unique des noms e2e (`uniqueName`, `e2e/todo-pro.ts`) doit rester court (`e2e-<run>-<départ>-<compteur>`, ~20 caractères) ; une base de nom trop longue fait refuser la création (`category_name_too_long`).
- Tests de base dans un worktree neuf : « DATABASE_TEST_URL … requises », aucun test joué → `.env` est ignoré par git, un worktree n'en a pas → sans ce fichier, ces tests ne se prouvent qu'en CI.
- (To-do Pro) La spec désarme un jeton par Échap, qui n'existe pas au clavier d'un iPhone → toute action réservée à une touche physique a aussi une ligne ou un bouton à toucher (`use-quick-syntax.ts`, « Garder … comme texte » : ligne du menu et bouton du message).
- (To-do Pro) Lint `react-hooks/refs` en erreur sur un hook qui construit au rendu des lignes de menu avec leurs gestes, dès qu'un geste écrit une ref → garder la valeur en état (`restore`, `use-quick-syntax.ts`).
- (To-do Pro) `fireEvent.change` avec `selectionStart` replace le curseur à la fin (la valeur est posée après) → pour une saisie au milieu du texte : setter natif de `value`, `setSelectionRange`, puis `fireEvent.input` (`TaskQuickAddForm.test.tsx`).
- (To-do Pro) `Autocomplete` de Base UI avec une saisie à jetons : choisir une ligne recopie son libellé dans le champ (`onValueChange`, raison `item-press`, à ignorer) et Échap agit avant notre code → `event.preventBaseUIHandler()` dans `onKeyDown` de l'`Input` (`PalettePanel.tsx`).
- (To-do Pro) Côté Pro, l'ajout rapide lit les récents dès l'ouverture → un test qui compte tous les appels de `runAppAction` casse → filtrer par nom d'action (`TaskQuickAddForm.test.tsx`).
- (To-do Pro) `loading.test.tsx` rend la page de chargement sans `NextIntlClientProvider` → tout nouveau contrôle client posé dans le givre y est remplacé par un `vi.mock`.
- (To-do Pro) Un test jsdom qui cherche le `textbox` d'un champ casse dès qu'on lui donne `role="combobox"`, y compris hors du dossier du composant (`ShellScopeProvider.test.tsx`) → chercher les sélecteurs dans tout `src/` et `e2e/`.
- (To-do Pro, scénario 6 et tâche 29) « #modifs » n'est qu'un début de « Modifs site » : pas de résolution à la frappe → choisir la ligne du menu, ou taper « #modifssite ».
- (To-do Pro) « Par client » allumé : l'en-tête de section (44 px) est plus haut que celui de l'écran de chargement, les lignes descendent d'environ 28 px à l'arrivée du contenu (relevé à la relecture, non mesuré, non corrigé).
- (To-do Pro) e2e : les puces « Récents » de l'ajout rapide portent le nom du client, comme les lignes du menu de la pastille → `refOption` (`e2e/todo-pro.ts`, cherché dans toute la page) trouverait deux boutons pour un client qui a déjà une tâche → aujourd'hui aucun parcours ne le rechoisit ; sinon, limiter la recherche au menu.
- Page élargie à 390 px (barre d'onglets et « + » hors écran) par un nom long pourtant tronqué → un `sr-only` (absolu) dans un `truncate` sans ancêtre positionné échappe au rognage, jsdom n'en voit rien → `relative` sur l'élément tronqué (`ClientLegend.tsx`, `CategoryLegend.tsx`) ; e2e sur `scrollWidth <= clientWidth`.

## Corrections QA
<!-- Alimenté par /qa. Même format que les tâches. -->
- [x] Tuile « Tâches pro » à 390 px : avec un nom de client long, la pastille d'espace était écrasée (« N.. ») ; elle ne rétrécit plus dans les lignes de tuile, les légendes client et catégorie se tronquent (`TaskRow`, variante `tile`).

## Terminé
<!-- scribe déplace ici les tâches cochées avec la date. -->
