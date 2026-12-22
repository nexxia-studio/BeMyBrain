# Spec — To-do Pro, tranche 1 : clients, catégories par espace et saisie rapide (BRAIN-109)

**Créée le** : 2026-12-02 · **Statut** : relue par le CTO (2026-12-02), corrections intégrées ; en attente de validation d'Antoine avant le plan · **Plan** : à écrire après validation

Références : BRAIN-109 (décisions du 2026-12-02), `docs/features/todo-unifiee/spec.md` (modèle `tasks`, ajout rapide, palette, registre), `docs/features/todo-kanban/spec.md` (tableau, filtres), `docs/features/listes/spec.md` (catégories de la Wishlist), ADR-002, ADR-007, ADR-008, ADR-009, DESIGN.md.
Ces deux specs restent la référence de tout ce que celle-ci ne change pas.

**Vocabulaire.** Un **espace** est une ligne de `contexts` (Privé, Trustup, Nexxia), pas un workspace. Un espace **pro** a `kind = 'pro'`. Une **marque** est un client qui a un client parent.

## Objectif
Antoine ajoute une tâche pro en quelques secondes, rattachée à un client et à une catégorie de son espace, par syntaxe (« @gemology #seo Corriger les balises ») ou d'un tap. Il retrouve ensuite ses tâches par client.

## Décisions d'Antoine (2026-12-02, non rediscutées)
- Client = nouvel objet, rattaché à un espace pro (Nexxia surtout, Trustup possible).
- Client parent sur un seul niveau : HElo Cosmetics > Gemology, Origine, Ouate. Une marque n'a pas de marque.
- Catégories propres à chaque espace, jamais mélangées. Une seule par tâche, facultative. Listes de départ, modifiables :
  - Nexxia : SEO, Modifs site, Développement, Support, Admin.
  - Trustup : Modifs post-prod, Process et automatisation, Ticketing.
- Pas de niveau projet (BRAIN-21).
- Saisie par syntaxe ET par sélecteurs, dans l'ajout rapide et dans la palette, avec les puces des derniers clients.

## Hors périmètre
- Fiche client (BRAIN-113), factures (BRAIN-114), paiements (BRAIN-115), projets (BRAIN-21).
- Dictée, WhatsApp, Slack, connecteur Claude (BRAIN-38, BRAIN-27) : les actions sont seulement prêtes à leur servir.
- Suppression définitive d'un client ou d'une catégorie : archivage seulement.
- Déplacer un client ou une catégorie d'un espace à un autre.
- Marques de marques (un seul niveau).
- Syntaxe pour les tags, la date ou la priorité : les tags restent des pastilles.
- Couleur ou icône par client ou par catégorie.
- Tuile « Clients » du tableau de bord (`tiles.ts`, aujourd'hui vide) : tranche 2 (fiche client).
- Ordre manuel des clients (ordre alphabétique).
- Gestion des espaces eux-mêmes (BRAIN-30).

## Modèle de données
Migration additive `0018` (numéro à confirmer au plan). Conventions de `.claude/rules/neon.md` : `id uuid`, `workspace_id NOT NULL`, `created_at`, `updated_at` (trigger `app.set_updated_at`), RLS dans la même migration, une policy par verbe (`app.is_workspace_member`), GRANT par colonne, enums en `text` + CHECK. Toute FK vers une ligne métier est composite avec `workspace_id`.

### Règle centrale : client, catégorie et tâche du même espace
Tenue **par la base**, sans trigger :
1. Le client porte son espace (`clients.context_id NOT NULL`), la catégorie aussi (`task_categories.context_id NOT NULL`).
2. La tâche pointe le client par `(workspace_id, client_id, context_id)` et la catégorie par `(workspace_id, category_id, context_id)`. Comme la FK utilise le `context_id` de la tâche, la base refuse un client ou une catégorie d'un autre espace.
3. Une FK composite ne vérifie rien quand une de ses colonnes est NULL (MATCH SIMPLE, cf. sous-tâches dans `todo-unifiee/spec.md`). Deux CHECK ferment ce trou : `client_id IS NULL OR context_id IS NOT NULL`, et la même règle pour `category_id`.
4. Le client n'existe que dans un espace pro (voir `clients`). Une tâche avec client est donc toujours côté pro, par la FK existante `tasks_context_fk` (le côté suit le `kind` de l'espace).

Conséquences, voulues :
- Un espace qui a des clients ou des catégories ne peut plus être supprimé : la suppression est refusée par le NO ACTION de 0018 (clients, task_categories). Le CHECK de 0019 est une seconde barrière (le `ON DELETE SET NULL (context_id)` de `tasks` le violerait pour une tâche qui porte un client ou une catégorie) ; le SQLSTATE exact du refus n'est pas garanti. Les espaces ne se suppriment de toute façon pas dans l'app (BRAIN-30).
- Un espace pro qui a des clients ne peut plus passer en Privé : le CASCADE de `kind` vers `clients` est refusé (voir `clients.context_kind`).
- Changer l'espace d'une tâche qui a un client ou une catégorie : la mutation vide client et catégorie dans la même instruction, sauf s'ils sont fournis pour le nouvel espace. Sinon la FK refuse.
- Poser un client d'un autre espace sur une tâche (`tasks.update` avec `client`, sans `context`) : **l'espace suit le client**. La tâche passe dans l'espace du client, côté pro, ses sous-tâches suivent (espace et client), et la catégorie est vidée sur la parente et sur les sous-tâches. Tout se fait dans la même instruction. L'action renvoie `categoryCleared: true` et l'écran l'annonce. Si `context` est fourni et diffère de l'espace du client : `client_context_mismatch`.

### `clients` (nouvelle)
| Colonne | Type | Règle |
| --- | --- | --- |
| `id`, `workspace_id`, `created_at`, `updated_at` | | standard |
| `context_id` | uuid NOT NULL | FK `(workspace_id, context_id, context_kind)` → `contexts(workspace_id, id, kind)`, NO ACTION (suppression et mise à jour). Aucun GRANT UPDATE : un client ne change pas d'espace. |
| `context_kind` | text NOT NULL DEFAULT `'pro'` | CHECK `context_kind = 'pro'`, aucun droit d'écriture (même schéma que `kind` des listes, 0016). Sert seulement la FK : la base refuse un client dans un espace Privé. |
| `parent_id` | uuid NULL | FK `(workspace_id, parent_id, context_id)` → `clients(workspace_id, id, context_id)` : une marque est dans l'espace de son parent. CHECK `parent_id <> id`. |
| `name` | text NOT NULL | CHECK longueur 1 à 80 après `btrim`. Nettoyé par la mutation (espaces repliés, caractères de contrôle et invisibles refusés, comme `cleanLabel`). |
| `name_key` | text NOT NULL, colonne générée | `lower(regexp_replace(normalize(name, NFD), '[\u0300-\u036f]', '', 'g'))` (marques diacritiques U+0300 à U+036F retirées) : minuscules sans accents. Unique `(workspace_id, name_key)`. **Prouvé le 2026-12-02 sur `test` (transaction annulée), forme exacte : `lower(regexp_replace(normalize(name, NFD), '[\u0300-\u036f]', '', 'g'))` en littéral simple, `normalize` sans préfixe `pg_catalog.`, accepté en colonne générée STORED avec unique ; `normalize`, `lower` et `regexp_replace` sont IMMUTABLE.** Les formes `E'…'` et `U&'…'` passent aussi, inutiles. Pas de repli. **Même résultat que la fonction JS de comparaison** (`src/modules/core/name-key.ts`) : un test compare les deux sur une liste fixe (voir « Comparaison SQL et JS »). |
| `archived_at` | timestamptz NULL | Archivage, pas de suppression. |

- Unique `(workspace_id, id)` et `(workspace_id, id, context_id)` : cibles des FK.
- Index `(workspace_id, context_id)`, `(workspace_id, parent_id)`.
- **Nom unique dans le workspace, tous espaces confondus**, sans tenir compte de la casse ni des accents. « Gemology » et « gémology » ne peuvent pas coexister, et « @gemology » désigne donc au plus un client.
- **Un seul niveau**, tenu par `mutations.ts`, comme la profondeur des sous-tâches : un parent ne peut pas avoir de parent, et un client qui a des marques ne peut pas devenir une marque. Code `client_depth`. Test SQL direct qui documente que la base laisse passer l'écart (limite assumée, comme `subtask_depth`). Trigger possible plus tard, au prix d'une fonction de plus.
- RLS : SELECT, INSERT, UPDATE (`USING` et `WITH CHECK` sur `app.is_workspace_member`). Pas de DELETE : ni policy ni GRANT.
- GRANT : INSERT `(workspace_id, context_id, parent_id, name)`, UPDATE `(name, parent_id, archived_at)`.

### `task_categories` (nouvelle)
| Colonne | Type | Règle |
| --- | --- | --- |
| `id`, `workspace_id`, `created_at`, `updated_at` | | standard |
| `context_id` | uuid NOT NULL | FK `(workspace_id, context_id)` → `contexts(workspace_id, id)`, NO ACTION. Il faut ajouter à `contexts` l'unique `(workspace_id, id)` (additif). Pas de GRANT UPDATE. |
| `name` | text NOT NULL | CHECK 1 à 40 après `btrim`, nettoyé comme `clients.name`. |
| `name_key` | text NOT NULL, générée | Même expression que `clients.name_key`. Unique `(workspace_id, context_id, name_key)` : « SEO » peut exister à la fois dans Nexxia et dans Trustup. |
| `position` | integer NOT NULL | CHECK `position >= 0`. Ordre dans l'espace. |
| `archived_at` | timestamptz NULL | |

- Unique `(workspace_id, id, context_id)` : cible de la FK de `tasks`. Index `(workspace_id, context_id, position)`.
- Pas de colonne `key` traduite, contrairement aux listes : les catégories de départ sont du contenu d'Antoine, pas des libellés de l'app. Elles ne sont pas traduites (ADR-007 : le contenu saisi ne se traduit jamais).
- La base n'impose pas d'espace pro : une catégorie d'espace Privé reste possible plus tard sans migration. En tranche 1, l'interface et les actions ne gèrent que les catégories des espaces pro (`category_private_context` sinon). Décision Q2.
- RLS : SELECT, INSERT, UPDATE ; pas de DELETE. GRANT INSERT `(workspace_id, context_id, name, position)`, UPDATE `(name, position, archived_at)`.

### `tasks` (colonnes ajoutées)
| Colonne | Type | Règle |
| --- | --- | --- |
| `client_id` | uuid NULL | FK `tasks_client_fk` `(workspace_id, client_id, context_id)` → `clients(workspace_id, id, context_id)`, NO ACTION. CHECK `tasks_client_context_check` : `client_id IS NULL OR context_id IS NOT NULL`. |
| `category_id` | uuid NULL | FK `tasks_category_fk` `(workspace_id, category_id, context_id)` → `task_categories(workspace_id, id, context_id)`, NO ACTION. CHECK `tasks_category_context_check`, même forme. |

- Index partiels `WHERE deleted_at IS NULL` : `(workspace_id, client_id)`, `(workspace_id, category_id)`.
- GRANT INSERT et UPDATE `(client_id, category_id)` à `app_backend`.
- Un client ou une catégorie archivés restent sur leurs tâches. La mutation refuse de les poser sur une tâche (`client_archived`, `category_archived`) ; la base ne le contrôle pas.

### Sous-tâches
- Le client d'une sous-tâche suit sa parente, comme son espace. Il est hérité à la création et recopié quand la parente change, dans la même instruction `UPDATE … WHERE id = $1 OR parent_id = $1`. Sur une sous-tâche, `tasks.update` refuse `client` (`subtask_follows_parent`).
- La catégorie est propre à chaque tâche, sous-tâches comprises : une sous-tâche « Support » sous une parente « Développement » est permise. Quand l'espace change, la mutation vide les catégories de la parente et des sous-tâches. À la création, une sous-tâche sans catégorie n'hérite pas de celle de sa parente (décision Q5).
- Rattacher une tâche à une parente (`tasks.setParent`) lui donne le client de la parente. Si cela fait changer son espace, sa catégorie est vidée.

### Clients récents
Aucune colonne : `listRecentClients` lit les tâches actives et non archivées, groupe par `client_id` et trie par `max(created_at)` décroissant. Elle garde au plus 5 clients non archivés, tous espaces pro confondus.

### Catégories de départ
- Une seule fonction, `createStarterCategories(workspaceId, contextId, tx)` dans `src/modules/tasks/`. Elle ne fait rien si l'espace a déjà une catégorie, archivée comprise : ni doublon, ni retour d'une catégorie renommée ou archivée.
- Elle choisit la liste d'après le nom de l'espace, comparé comme `name_key` : « nexxia » donne la liste Nexxia, « trustup » la liste Trustup. Un autre espace pro n'a pas de liste de départ (`no_starter_categories`), et son écran vide ne montre que « Ajouter une catégorie ».
- Elle est appelée par le bouton « Créer les catégories de départ » de l'écran vide de Réglages > Catégories (action `tasks.createStarterCategories`) et par `scripts/seed.ts`, pour chaque espace pro. `migrate-production.yml` lance `pnpm db:seed` : à la fusion, les catégories de départ de Nexxia et de Trustup sont créées par le seed (décision CTO du 2026-12-03). Le bouton reste pour un espace vidé ou un nouveau compte.
- Elle ne doit importer ni `server-only` ni rien qui en dépende : le seed passe par `tsx`, qui ne fournit pas ce paquet (gotcha `server-only` dans un module chargé par le seed). Verrou : la frontière eslint `privilegedDbImports`.
- Pas dans la migration : les espaces sont des données propres à chaque branche, et une migration qui les chercherait par nom serait fragile.

### Nettoyage des tests
`clients` et `task_categories` entrent dans `DELETE_ORDER` (`tests/factories/sweep-fixtures.ts`) dans la même PR, après `tasks` (gotcha du 2026-11-30). Les marques passent avant leurs parents : `parent_id IS NOT NULL` d'abord.

## Syntaxe de saisie
Une seule fonction pure, sans zod ni React, partagée par l'ajout rapide et la palette : `src/modules/tasks/quick-syntax.ts`. Elle découpe le texte, la résolution des noms vient des listes lues. Tests unitaires couvrant chaque règle ci-dessous.

### Signes
- `@` = client, `#` = catégorie.
- **Pas de conflit avec les tags** : l'ajout rapide n'a aucune syntaxe aujourd'hui, les tags s'y choisissent par pastille (`todo-unifiee/spec.md`, « sans syntaxe ») et aucun code de `src/` ne lit `#`. Si les tags reçoivent une syntaxe un jour, ils prendront un autre signe (`+`). Note à ajouter dans `todo-unifiee/spec.md`.

### Jeton
- Un jeton commence par `@` ou `#` placé au début du texte ou juste après une espace, suivi d'au moins un caractère autre qu'une espace. Il s'arrête à l'espace suivante.
- Pas de jeton au milieu d'un mot : « antoine@nexxia.be », « C# » et « 50% #2 » restent du texte (« #2 » est un jeton, voir « sans correspondance »).
- Les noms à plusieurs mots se trouvent par leur début : « @helo » trouve « HElo Cosmetics ». La forme compacte, sans espaces ni ponctuation, marche aussi : « @helocosm » trouve « HElo Cosmetics », « @modifssite » trouve « Modifs site ». Après l'espace, le reste de la saisie revient au titre.
- **Comparaison** : minuscules, sans accents (NFD puis retrait des diacritiques, la même règle que `name_key`). « @Gémology », « @GEMOLOGY » et « @gemo » trouvent tous « Gemology ». La recherche de préfixe se fait sur le nom entier et sur chacun de ses mots : « @cosm » trouve « HElo Cosmetics ».
- Le curseur dans un jeton ouvre le menu de suggestions (voir plus bas). Un jeton ne compte que s'il est **résolu**, c'est-à-dire choisi dans le menu ou trouvé par correspondance exacte unique. Il quitte alors le titre et devient une puce (« Gemology », « SEO ») qu'on retire en la touchant (×) ou avec Retour arrière en tête de champ.
- **Correspondance exacte** : le jeton compacté est égal au nom compacté d'un seul client, ou d'une seule catégorie de l'espace visé, **et n'est le préfixe d'aucun autre nom**. Il se résout alors à l'espace qui suit, sans passer par le menu. Exemple : « @gemology » suivi d'une espace donne la puce Gemology. Contre-exemple : avec « Ouate » et « Ouate France », « @ouate » suivi d'une espace ne se résout pas, le menu reste ouvert sur « Ouate » en surbrillance, et Entrée le choisit.
- Un seul client et une seule catégorie par tâche. Un second jeton `@` résolu remplace le client, un second `#` la catégorie.

### Comparaison SQL et JS
La fonction JS de comparaison (`src/modules/core/name-key.ts`, minuscules et accents retirés, partagée par les menus de la PR A et par `quick-syntax.ts`) et l'expression SQL de `name_key` doivent donner le même résultat, sinon la syntaxe trouverait un client que l'unicité ignore, ou l'inverse. Un test de base les compare sur une liste fixe : accents (« Éléonore », « Gémology »), « ç » (« Façade »), « ß » (« Straße »), « æ » et « œ » (« Ægir », « Œuvre »), émoji (« Café ☕ »), espaces multiples et en bord. Il vérifie l'égalité entre JS et SQL, pas une forme attendue : « ß », « æ » et « œ » n'ont pas de décomposition NFD, ils restent tels quels des deux côtés.

### Plusieurs correspondances
- Le menu les liste dans cet ordre : correspondance exacte, puis clients récents, puis ordre alphabétique. 8 lignes au plus, défilantes.
- Une marque s'affiche « Gemology · HElo Cosmetics », un parent « HElo Cosmetics · 3 marques ». Taper le nom du parent propose le parent puis ses marques.
- Pour une catégorie : la pastille de l'espace s'affiche à côté du nom quand l'espace de la tâche n'est pas encore fixé (« SEO · Nexxia », « SEO · Trustup »).
- Ce qui est archivé ne s'affiche pas.
- Navigation : flèches haut et bas, Entrée choisit la ligne en surbrillance (la première par défaut), Échap ferme le menu.

### Client ou catégorie introuvable
- Rien ne se crée en silence. Le menu affiche « Aucun client « gemolgy » » et une ligne « Créer le client « Gemolgy » », **jamais en surbrillance par défaut**. Pour la catégorie : « Créer la catégorie « x » dans Nexxia ».
- Créer un client depuis le menu ouvre une petite étape dans le même menu : espace (pré-rempli avec l'espace de la tâche, sinon Nexxia ou le premier espace pro) et parent facultatif. Puis « Créer », qui appelle `clients.create` et résout le jeton. Une catégorie se crée dans l'espace de la tâche. S'il n'est pas fixé, il faut le choisir dans la même étape.
- **Jeton non résolu à l'envoi** (Entrée ou « Ajouter » pendant qu'un jeton ouvert n'a pas de correspondance) : la tâche n'est pas créée. Le champ affiche « Choisis un client, ou garde « @gemolgy » comme texte. » (catégorie : « Choisis une catégorie, ou garde « #x » comme texte. »). Le message ne mentionne pas Échap. Sous le message, un bouton « Garder « @gemolgy » comme texte » (`min-h-11`, FR/EN) **désarme** le jeton ; sur ordinateur, Échap fait de même (un iPhone n'a pas de touche Échap). Le bouton ne prend pas le focus au champ. Avec plusieurs jetons non résolus (`@` ou `#`), il vise celui que cite le message, puis le message passe au suivant. Tant que le message est affiché, la ligne « Aucun … » du menu disparaît ; « Créer » et « Garder » restent. Le jeton désarmé est souligné en pointillé, reste du texte et part tel quel dans le titre. Un jeton désarmé ne se réarme que si on le modifie.
- `#` suivi de chiffres seuls (« #2 », « #123 ») : pas de menu, toujours du texte (numéros de ticket).

### Effets sur le côté et l'espace
- **Choisir un client** place la tâche côté pro, dans l'espace du client : les pastilles Espace et Côté de l'ajout rapide changent, et un message bref « Tâche côté Pro · Nexxia » s'affiche. La bascule Privé / Pro de la coque ne bouge pas : elle reste le filtre de l'écran.
- **Choisir une catégorie** sans espace fixé fixe l'espace de la catégorie. Avec un espace fixé, seules ses catégories sont proposées.
- **Client et catégorie incompatibles** : si le client choisi n'est pas dans l'espace de la catégorie déjà posée, la catégorie est retirée et un message le dit (« Catégorie retirée : elle appartient à Trustup »). La puce disparaît. Même règle quand l'espace change à la main : client et catégorie d'un autre espace sont retirés, avec le message.
- Côté Privé, `@` et `#` fonctionnent aussi : choisir un client fait passer la tâche en Pro, comme ci-dessus.

## Écrans (mobile d'abord, 390 px)
Curseurs nexxia-design de la to-do : VARIANCE 3 · MOTION 4 · DENSITY 6. Composants et tokens de DESIGN.md seulement, aucune couleur ni police nouvelle. Client et catégorie n'ont pas de couleur à eux : la pastille d'espace garde la sienne, le client s'écrit à l'encre, la catégorie en `text-muted-foreground`. Textes en FR et EN (ADR-007, next-intl).

### Ajout rapide (`src/components/quick-add/`)
- Champ titre inchangé (relais de focus iOS compris, gotcha du clavier). Il accepte la syntaxe ci-dessus, et les puces résolues se placent en tête du champ.
- **Puces des derniers clients** : une rangée défilante sous le titre, au plus 5 clients récents, une puce d'un tap (`min-h-11`). Un tap pose le client avec les effets décrits plus haut, un second tap le retire. Visible seulement quand le côté de la tâche est Pro (décision Q3) ; côté Privé, la pastille Client reste disponible. Absente s'il n'y a encore aucun client. La rangée s'efface aussi tant que le menu `@` / `#`, l'étape « Créer » ou le message de jeton non résolu est ouvert (critique design, PR B).
- **Rangée de pastilles** : Espace, **Client**, **Catégorie**, Date, Tags, dans cet ordre. Même menu flottant ancré que les menus actuels : au-dessus du tiroir, jamais de panneau qui monte du bas.
  - **Client** : champ de recherche (mêmes règles de comparaison que la syntaxe), récents en tête, puis tous les clients groupés par espace, marques en retrait sous leur parent. « Aucun » en tête pour retirer. « Créer le client « … » » en bas quand la recherche ne trouve rien.
  - **Catégorie** : catégories de l'espace de la tâche, dans leur ordre. Sans espace fixé : toutes les catégories des espaces pro, groupées par espace. « Aucune » pour retirer, « Créer la catégorie « … » » en bas.
- Après une création réussie : titre, date, tags et catégorie vidés ; **espace et client gardés**. La rafale de tâches pour un même client est le cas courant (décision Q4).
- Le message « Tâche ajoutée » existant reste ; il ne cite pas le client.

### Palette
- La saisie libre accepte la syntaxe. L'élément « Ajouter la tâche « Corriger les balises » » porte les puces résolues en légende (« Gemology · SEO »).
- Quand le curseur est dans un jeton, la liste de la palette propose les clients ou les catégories correspondants (« Client · Gemology »), avec les mêmes règles d'ordre, de création et de jeton non résolu. Choisir une ligne résout le jeton et laisse la palette ouverte.
- Commandes ajoutées : « Gérer les clients », « Gérer les catégories ».
- Origine `palette`, inchangée.

### Liste `/tasks` et tableau
- **Ligne et carte** : la légende ajoute le client après la pastille d'espace (marque seule : « Gemology »), puis la catégorie. Ellipse au-delà de la largeur, nom complet dans le libellé accessible.
- **Filtres** (côté Pro seulement ; côté Privé ils n'apparaissent pas) : deux menus dans l'en-tête, à côté du filtre d'espace.
  - **Client** : « Tous », clients non archivés groupés comme dans le sélecteur, puis « Sans client ». Choisir un parent montre ses tâches et celles de ses marques ; choisir une marque ne montre qu'elle.
  - **Catégorie** : « Toutes », catégories de l'espace filtré (de tous les espaces pro, groupées, sans filtre d'espace), puis « Sans catégorie ».
  - Un client d'un autre espace que celui du filtre n'est pas proposé. Changer le filtre d'espace retire un filtre client ou catégorie devenu incompatible.
  - Le tableau a les mêmes filtres.
  - Les filtres sont gardés dans l'adresse (`?client=<id>&category=<id>`), pour qu'on puisse partager ou garder un lien vers « tâches Gemology » (décision Q6). **L'adresse ne lit ni n'écrit les cookies de côté et d'espace**, et ces cookies ne lisent ni n'écrivent l'adresse : deux mécanismes séparés. Un identifiant d'adresse introuvable, archivé ou incompatible avec l'espace filtré est ignoré : la liste s'affiche sans ce filtre, sans erreur.
  - Sur mobile, les filtres actifs s'affichent en puces sous l'en-tête, avec × pour les retirer.
- **Grouper par client** (vue liste seulement, côté Pro) : un interrupteur « Par client » dans l'en-tête, mémorisé dans un cookie comme les options du tableau.
  - Allumé, les sections par échéance laissent place à une section par client parent ou client sans marque. Elles sont triées par ordre alphabétique, « Sans client » en dernier.
  - Une section parent rassemble les tâches du parent et de ses marques. Chaque ligne d'une marque porte son nom en légende, le titre de section porte le parent et le nombre de tâches.
  - Dans une section, l'ordre est celui de la liste (échéance, heure, priorité, création), et une tâche en retard garde sa date en braise. Les sous-tâches suivent les règles existantes, avec le client de leur parente.
  - Sections repliables, état non mémorisé.
  - Règle portée par une fonction pure de `src/modules/tasks/` (testée), pas par le composant.
- Vide filtré : « Rien pour Gemology » + lien « Voir tous les clients ».

### Détail d'une tâche
- Propriétés : **Client** et **Catégorie** après « Côté et espace ». Mêmes menus que l'ajout rapide, et chaque changement appelle `tasks.update`.
- Pour une sous-tâche, le client s'affiche en lecture seule avec la mention « Suit la tâche parente ».
- Un client ou une catégorie archivés s'affichent avec « (archivé) » et ne se proposent plus dans les menus.

### Gestion des clients `/settings/clients`
- Accès : section « To-do Pro » des Réglages, commande de palette, et lien « Gérer les clients » en bas du menu Client.
- Une section par espace pro. Clients par ordre alphabétique, marques en retrait sous leur parent, avec le nombre de tâches ouvertes en légende.
- « Ajouter un client » : nom, espace, parent facultatif (parents du même espace, sans marque).
- Tap sur une ligne : feuille d'édition avec le nom, le parent (« Aucun » ou un client du même espace sans parent), « Archiver ».
- **Archiver un parent archive ses marques**, avec le même horodatage. Le désarchiver désarchive celles qui portent cet horodatage, et seulement elles (même règle que la corbeille des sous-tâches). Une marque ne se désarchive pas seule si son parent est archivé (`client_parent_archived`).
- Interrupteur « Archivés » pour les voir et les désarchiver.
- États vide (« Aucun client dans Nexxia » + « Ajouter un client »), chargement et erreur.

### Gestion des catégories `/settings/categories`
- Même accès. Segments par espace pro (Nexxia, Trustup), puis la liste ordonnée.
- Espace sans aucune catégorie : écran vide avec « Créer les catégories de départ » (Nexxia et Trustup seulement, voir « Catégories de départ ») et « Ajouter une catégorie ».
- Ajouter, renommer (tap sur la ligne), archiver.
- **Ordonner** par « Monter » / « Descendre » dans le menu de la ligne : boutons accessibles, pas de glisser sur mobile (décision Q7).
- Les catégories archivées sont en bas, derrière un interrupteur, et se désarchivent.

### Mouvement et livraison
Interactions Motion de DESIGN.md § 7 seulement (puce qui apparaît, menu, ligne). Pas de moment signature. Avant livraison : anti-slop puis `/impeccable critique` sur l'ajout rapide, les filtres et les deux écrans de gestion.

## Registre d'actions (ADR-009)
Module neuf `src/modules/clients/` (`queries.ts`, `mutations.ts`, `actions.ts`, `schemas.ts`, `errors.ts`) : la fiche, les factures et les paiements s'y grefferont. Les catégories de tâches vont dans `src/modules/tasks/` (`categories.ts` ou fichiers existants, au plan). Lectures exposées dans `queries.ts` (ADR-004).

Toute écriture passe par le registre, y compris depuis les écrans. Descriptions en anglais pour un modèle, `z.strictObject`, `.describe()` sur le schéma externe en dernier (gotcha zod 4). Codes d'erreur stables, chacun avec un message anglais qui dit quoi faire et une traduction d'interface FR/EN. Un modèle désigne un client, un espace ou une catégorie **par son nom**, résolu comme la syntaxe (casse et accents ignorés, nom exact compacté : pas de préfixe pour une action).

| Action | Accès | Canaux | Rôle |
| --- | --- | --- | --- |
| `clients.list` | read | web, assistant | Clients avec `id`, `name`, `context`, `parentId`, `parentName`, `brandCount`, `archived`. Filtres `context` (nom), `includeArchived` (défaut faux), `query` (préfixe, mêmes règles que la syntaxe). |
| `clients.listRecent` | read | web, assistant | Les 5 clients récents. |
| `clients.create` | write | web | `name`, `context` (nom d'espace pro) ou `parent` (nom). Une marque prend l'espace de son parent : `context` et `parent` d'espaces différents → `client_context_mismatch`. |
| `clients.update` | write | web | `id`, `name?`, `parent?` (nom, ou `null` pour détacher). |
| `clients.archive` | write | web | Archive, avec ses marques. |
| `clients.unarchive` | write | web | Désarchive, avec les marques archivées en même temps. |
| `tasks.listCategories` | read | web, assistant | Catégories d'un espace (`context`, nom) ou de tous les espaces pro, dans l'ordre, `includeArchived`. |
| `tasks.saveCategory` | write | web | Crée (`context`, `name`) ou renomme (`id`, `name`). Nouvelle catégorie en fin de liste. |
| `tasks.moveCategory` | write | web | `id`, `direction` `up` ou `down`. |
| `tasks.archiveCategory` / `tasks.unarchiveCategory` | write | web | |
| `tasks.create` (étendue) | write | inchangés | Paramètres ajoutés : `client` (nom) et `category` (nom). `client` fixe le côté pro et l'espace du client. `context` fourni et différent → `client_context_mismatch`. `category` se cherche dans l'espace de la tâche. Sans espace, il faut le nom de l'espace (`context_required`). |
| `tasks.update` (étendue) | write | inchangés | `client` et `category` : nom, ou `null` pour retirer. Changer `context` sans les fournir les vide. Un `client` d'un autre espace, sans `context` : l'espace suit le client, les sous-tâches suivent, la catégorie est vidée, réponse `categoryCleared: true`. |
| `tasks.createStarterCategories` | write | web | `context` (nom). Crée la liste de départ de l'espace s'il n'a aucune catégorie. Sinon ne fait rien, sans erreur. |
| `tasks.list`, `tasks.listBoard` (étendues) | read | inchangés | Filtres `client` (nom ; un parent inclut ses marques ; `"none"` = sans client) et `category` (nom ; `"none"`). Chaque tâche lue porte `client` (`id`, `name`, `parentName`) et `category` (`id`, `name`). |

Codes d'erreur nouveaux : `client_not_found`, `client_archived`, `client_name_taken`, `client_depth`, `client_context_mismatch`, `client_parent_archived`, `category_not_found`, `category_archived`, `category_name_taken`, `category_private_context`, `context_required`. Le `subtask_follows_parent` existant s'étend à `client`. Ajout : `no_starter_categories`. Ajoutés à la tâche 5 : `name_too_long` (nom de plus de 80 caractères), `client_private_context` (client dans un espace Privé), `context_not_found` (espace absent du workspace), `client_busy` (interblocage 40P01 ou relecture du parent épuisée : réessayer) ; chacun a un message anglais pour un modèle et une traduction FR/EN d'interface, à poser à la tâche 10. `client_parent_archived` sert aussi à la création d'une marque sous un parent archivé. Ajoutés à la tâche 7 (dans `TaskErrorCode`, traductions `tasks.errors.*` déjà posées) : `category_name_too_long` (nom de plus de 40 caractères), `category_busy` (interblocage 40P01 : réessayer) ; `category_name_taken` porte `archived` et `id` comme `client_name_taken`. `context_not_found` sert aussi aux catégories (espace absent du workspace). Ajoutés à la tâche 8 (dans `TaskErrorCode`, messages anglais et traductions `tasks.errors.*` posés) : `client_not_found`, `client_archived`, `client_context_mismatch` (aussi pour `side: private` demandé avec un client) lèvent aussi côté tâches ; `category_archived` ; `category_context_mismatch` (catégorie d'un autre espace que celui de la tâche, ou tâche sans espace). `categoryCleared: true` n'est renvoyé que si une catégorie a réellement été vidée par le déplacement dû au client.

**Nom pris par un élément archivé.** `client_name_taken` et `category_name_taken` portent `archived: true` et l'`id` de l'élément archivé quand le nom appartient à un client ou à une catégorie archivés. L'écran propose alors « Désarchiver Gemology » : il prend le nom dans ses propres listes, pas dans l'erreur. Message anglais pour un modèle : « An archived client already uses this name. Unarchive it with clients.unarchive and the returned id. » (de même pour une catégorie).

**Aucun nom dans les traces.** Aucun nom de client ni de catégorie ne figure dans les messages d'erreur serveur, les journaux (`console.*`, journaux structurés) ni Sentry. Les erreurs ne portent que des codes et des identifiants, jamais la valeur reçue (règle déjà posée par `todo-unifiee/spec.md` pour les tâches). Les jetons saisis (« @gemolgy ») n'entrent pas dans les miettes de pain de Sentry. Verrou par test : une action en échec avec un nom repère ne laisse ce nom ni dans le message renvoyé ni dans ce qui part vers Sentry (transport factice, voir `src/lib/sentry-client-envelope.test.ts`).

`toToolDefinitions("assistant")` ajoute `clients.list`, `clients.listRecent` et `tasks.listCategories`. L'assistant n'écrit pas de client en tranche 1 : il crée des tâches avec un client existant (décision Q8).

Touchent au registre et écrivent : tâches `[security]` au plan.

## Critères d'acceptation

Données et sécurité
- [ ] Avec la connexion `app_backend`, une lecture ou une écriture sur `clients` ou `task_categories` d'un autre workspace est refusée (42501 ou zéro ligne).
- [ ] `DELETE` sur `clients` et `task_categories` par `app_backend` : 42501.
- [ ] `app_backend` ne peut modifier ni `context_id`, ni `context_kind`, ni `name_key` (42501 ou erreur de colonne générée).
- [ ] Un client dans un espace Privé est refusé par la base (FK, SQL direct).
- [ ] Une marque d'un autre espace que son parent est refusée par la base.
- [ ] Une tâche dont le client ou la catégorie appartiennent à un autre espace qu'elle est refusée par la base, même en contournant `mutations.ts` (SQL direct). Le témoin positif, avec le même espace, passe ; les fixtures sont du même côté (gotcha « FK vert pour une mauvaise raison »).
- [ ] Une tâche avec client ou catégorie et `context_id` NULL est refusée par la base (CHECK).
- [ ] Une tâche qui référence le client ou la catégorie d'un autre workspace est refusée par la base.
- [ ] Passer en Privé un espace qui a des clients est refusé par la base. Supprimer un espace qui a des clients ou des catégories aussi.
- [ ] « Gemology » puis « gémology » dans le même workspace : `client_name_taken` (et refus en base). « SEO » dans Nexxia et dans Trustup : permis. Deux « SEO » dans Nexxia : `category_name_taken`.
- [ ] Marque d'une marque, ou parent donné à un client qui a des marques : `client_depth`.
- [ ] Test d'isolation du module `clients` et des catégories (ADR-002) : session A, rien de B en lecture ni en écriture, par le registre.

Règles métier
- [ ] Créer une tâche avec un client depuis le côté Privé la place côté pro, dans l'espace du client.
- [ ] Changer l'espace d'une tâche qui a client et catégorie les vide, sur la parente et ses sous-tâches. La tâche reste lisible et l'écran l'annonce.
- [ ] `tasks.update` qui pose un client d'un autre espace (tâche Nexxia « SEO », avec deux sous-tâches catégorisées, et client Trustup) : la tâche et ses sous-tâches passent dans Trustup avec ce client, leurs catégories sont vidées, la réponse porte `categoryCleared: true` et l'écran affiche « Catégorie retirée : elle appartient à Nexxia ». Avec `context: "Nexxia"` en plus : `client_context_mismatch`, rien ne change.
- [ ] Créer « Gemology » alors qu'un « Gemology » archivé existe : `client_name_taken` avec `archived: true` et son id ; l'écran propose « Désarchiver Gemology », qui le désarchive. Même chose pour une catégorie.
- [ ] Aucun nom de client ni de catégorie dans un message d'erreur serveur, un journal ou un envoi Sentry (test avec nom repère).
- [ ] « Créer les catégories de départ » sur Nexxia vide crée SEO, Modifs site, Développement, Support, Admin dans cet ordre. Un second appel ne crée rien. Sur un espace pro d'un autre nom, le bouton n'existe pas et l'action renvoie `no_starter_categories`.
- [ ] Une sous-tâche prend le client de sa parente à la création, et le suit quand la parente change de client ; `tasks.update` d'une sous-tâche avec `client` renvoie `subtask_follows_parent`.
- [ ] Un client ou une catégorie archivés restent affichés sur leurs tâches, mais ne se posent plus sur une tâche (`client_archived`, `category_archived`) et disparaissent des menus et de la syntaxe.
- [ ] Archiver HElo Cosmetics archive Gemology, Origine et Ouate. Le désarchiver les désarchive, sauf une marque archivée avant lui.
- [ ] `clients.listRecent` renvoie au plus 5 clients, du plus récent au plus ancien selon leur dernière tâche active, sans client archivé.
- [ ] Le seed crée les 5 catégories de Nexxia et les 3 de Trustup dans l'ordre du ticket, par la même fonction que le bouton. Relancé, il ne crée aucun doublon et ne remet pas une catégorie renommée ou archivée.

Syntaxe (tests unitaires de `quick-syntax.ts`)
- [ ] « @gemology #seo Corriger les balises » donne le client Gemology, la catégorie SEO de Nexxia et le titre « Corriger les balises ».
- [ ] « @Gémology », « @GEMO » (choisi dans le menu) et « @gemology » désignent le même client. « @helocosm » et « @cosm » trouvent « HElo Cosmetics ».
- [ ] « antoine@nexxia.be », « C# » et « #123 » restent dans le titre, sans menu.
- [ ] « @gemolgy » sans correspondance : la tâche n'est pas créée à l'envoi et le message s'affiche ; après Échap (ou le bouton « Garder « @gemolgy » comme texte »), la tâche se crée avec « @gemolgy » dans le titre.
- [ ] « Créer le client » n'est jamais l'élément en surbrillance par défaut. Aucun client ne se crée sans un choix explicite.
- [ ] « #seo » sans espace fixé propose « SEO · Nexxia » et « SEO · Trustup ». Choisir le premier fixe l'espace Nexxia.
- [ ] « @gemology #ticketing » (catégorie de Trustup) : la catégorie n'est pas proposée dans Nexxia. Posée avant le client, elle est retirée avec le message.
- [ ] Un second `@` résolu remplace le premier client.
- [ ] Avec « Ouate » et « Ouate France », « @ouate » suivi d'une espace ne se résout pas automatiquement : le menu reste ouvert, « Ouate » en surbrillance. Avec « Gemology » seul, « @gemology » suivi d'une espace se résout.
- [ ] Test de base : l'expression SQL de `name_key` et la fonction JS de comparaison donnent le même résultat sur la liste fixe (accents, ç, ß, æ, œ, émoji, espaces multiples).

Écrans
- [ ] Ajout rapide en 390 px : les puces des 5 derniers clients posent le client d'un tap. Les pastilles Client et Catégorie ouvrent leur menu ancré au-dessus du tiroir, clavier ouvert.
- [ ] Après « Ajouter » : client et espace gardés, catégorie, titre, date et tags vidés.
- [ ] Palette : « @gemology Relancer » montre « Ajouter la tâche « Relancer » · Gemology ». La tâche est créée avec ce client, origine `palette`.
- [ ] Le filtre client sur HElo Cosmetics montre les tâches du parent et des trois marques. Le filtre sur Gemology ne montre que Gemology. « Sans client » ne montre que les tâches sans client. Les filtres valent pour la liste et le tableau, survivent au rechargement (adresse) et sont absents côté Privé.
- [ ] « Par client » regroupe les tâches : une section par parent ou client sans marque, « Sans client » en dernier, ordre interne de la liste. L'état est mémorisé.
- [ ] `/settings/clients` et `/settings/categories` : ajouter, renommer, rattacher (clients), ordonner (catégories), archiver, désarchiver ; états vide, chargement et erreur.
- [ ] Tuiles « To-do pro » et « Aujourd'hui » : client et catégorie en légende, comme dans la liste (décision Q10).
- [ ] Une adresse `?client=` d'un client archivé ou inconnu affiche la liste sans filtre, sans erreur ; changer de côté ou d'espace ne lit ni n'écrit les cookies par l'adresse, et ne modifie l'adresse que pour retirer un filtre devenu incompatible ; ouvrir une adresse filtrée ne change pas les cookies.
- [ ] Tous les textes en FR et EN ; noms de clients et de catégories jamais traduits.

Registre
- [ ] `toToolDefinitions("assistant")` contient `clients.list`, `clients.listRecent` et `tasks.listCategories`, avec un JSON Schema valide sans `workspaceId`, `userId` ni `origin`, et une description sur chaque champ.
- [ ] `tasks.create` avec `client: "gemology"` (casse et accents ignorés) crée une tâche Pro dans l'espace du client. Avec `client: "gemo"` : `client_not_found` (pas de préfixe pour une action).
- [ ] Chaque nouveau code d'erreur a un message anglais et une traduction FR/EN.

## Scénarios utilisateur (joués par /qa)
Compte e2e :
- Chaque nom de client et de catégorie créé par un test porte un **suffixe unique par exécution** (ex. « Gemology e2e-<id d'exécution>-<n> »). Les parts e2e tournent en parallèle sur le même compte, et le nom est unique dans le workspace.
- Chaque test crée ses propres clients, catégories et tâches et les nettoie en `afterEach` : tâches à la corbeille, clients et catégories archivés (pas de DELETE). Aucun test ne dépend des données d'un autre, ni des catégories de départ du compte. Le scénario 8 travaille sur des catégories créées par le test.
- L'espace Trustup du compte e2e doit rester vide de tâches à la fin (gotcha `todo-parente`, `effets-de-verre`).
- Les noms archivés s'accumulent sur le compte e2e : sans DELETE, ils restent, mais leurs suffixes uniques empêchent tout conflit.
- Dans les scénarios ci-dessous, les noms sont écrits sans suffixe pour la lecture.

1. **Clients et marques** (mobile 390 px) : Antoine ouvre Réglages > Clients, crée « HElo Cosmetics » dans Nexxia, puis « Gemology », « Origine » et « Ouate » avec HElo Cosmetics pour parent. La liste les montre en retrait sous le parent.
2. **Saisie par syntaxe** (mobile) : côté Privé, il touche le « + », tape « @gem ». Le menu propose « Gemology · HElo Cosmetics », il le choisit, puis tape « #se », choisit « SEO » et termine par « Corriger les balises ». Les puces Gemology et SEO s'affichent, la pastille d'espace passe à Nexxia avec le message « Tâche côté Pro · Nexxia ». Il valide. La tâche apparaît dans la liste Pro filtrée Nexxia avec « Gemology · SEO » en légende. Le champ garde Gemology pour la tâche suivante.
3. **Saisie par sélecteurs** (mobile) : côté Pro, il touche la puce récente « Gemology », ouvre la pastille Catégorie, choisit « Support », tape « Répondre au mail » et valide. Même résultat sans aucun signe tapé.
4. **Client inconnu** (ordinateur) : dans l'ajout rapide, il tape « @gemolgy Test » puis Entrée. La tâche n'est pas créée et le message s'affiche. Il corrige en « @gemology » et la puce se résout. Variante : Échap, puis la tâche « @gemolgy Test » est créée sans client. Variante mobile (390 px) : au lieu d'Échap, il touche « Garder « @gemolgy » comme texte » sous le message, puis « Ajouter ».
5. **Créer un client depuis la saisie** (mobile) : il tape « @lumen », choisit « Créer le client « Lumen » », garde Nexxia, sans parent, et crée. La puce Lumen se pose. Lumen apparaît ensuite dans Réglages > Clients.
6. **Palette** (ordinateur, ⌘K) : il tape « @origine #modifs Changer le bandeau » et choisit « Ajouter la tâche « Changer le bandeau » · Origine · Modifs site ». La tâche est créée, origine `palette`.
7. **Filtrer et grouper** (mobile) : dans la liste Pro, il filtre sur HElo Cosmetics et voit les tâches de Gemology et d'Origine. Il retire le filtre, allume « Par client » et voit la section « HElo Cosmetics » avant « Lumen », avec « Sans client » en dernier. Il recharge : le regroupement est gardé. Il passe au tableau, filtre Catégorie « SEO » : seules les cartes SEO restent.
8. **Catégories d'un espace** (mobile) : dans Réglages > Catégories, segment Trustup, il ajoute « Facturation », la monte au-dessus de « Ticketing » et archive « Process et automatisation ». Dans l'ajout rapide avec un client Trustup, le menu Catégorie montre Modifs post-prod, Facturation, Ticketing, sans la catégorie archivée ; « #se » n'y propose pas la catégorie SEO de Nexxia.
9. **Changer d'espace** (ordinateur) : dans le détail d'une tâche « Gemology · SEO », il passe l'espace à Trustup. Client et catégorie sont vidés et le message le dit.
10. **Archiver un parent** (mobile) : il archive HElo Cosmetics. Gemology, Origine et Ouate disparaissent des puces, des menus et de « @ ». Leurs tâches gardent « Gemology (archivé) ». Il désarchive, et les trois marques reviennent.
11. **Langue** : en anglais, menus, messages, filtres et écrans de gestion sont en anglais ; « Modifs site » et « Gemology » restent tels quels.

## Données et sécurité (résumé)
- Nouvelles tables : `clients`, `task_categories`. Tables modifiées : `tasks` (`client_id`, `category_id`, deux FK, deux CHECK, deux index), `contexts` (unique `(workspace_id, id)`). Migration additive.
- RLS : SELECT, INSERT, UPDATE sur les deux tables neuves, filtre `app.is_workspace_member(workspace_id)`. Pas de DELETE. GRANT par colonne.
- Règle « même espace » tenue en base (FK composites + CHECK), « un seul niveau » et « non archivé » par les mutations.
- Accès uniquement par `src/modules/clients/` et `src/modules/tasks/`, `workspaceId` de la session.
- `[security]` au plan : la migration, chaque tâche qui touche le registre ou une action serveur qui écrit.
- Aucun nom de client ni de catégorie dans les erreurs serveur, les journaux et Sentry (voir « Registre d'actions »).
- Argent : non. Module sensible au sens de BRAIN-34 : non en tranche 1 (noms de clients seulement). Il le deviendra avec les factures (BRAIN-114).

## Livraison
Deux PR dans cette feature, sur la même spec. Chacune est validée sur iPhone par Antoine avant sa fusion.

**PR A — modèle, gestion, sélecteurs.**
- Migration (`clients`, `task_categories`, colonnes de `tasks`, unique de `contexts`), `DELETE_ORDER`.
- Module `src/modules/clients/`, catégories dans `src/modules/tasks/`, registre (toutes les actions ci-dessus), `createStarterCategories` et seed.
- Réglages > Clients et Réglages > Catégories.
- Pastilles Client et Catégorie dans l'ajout rapide et dans le détail.
- Filtres client et catégorie (liste et tableau, adresse).
- Légendes : ligne, carte, tuiles.

**PR B — saisie rapide.**
- `quick-syntax.ts` et son test de comparaison avec `name_key`.
- Syntaxe dans l'ajout rapide et dans la palette (menus, création depuis la saisie, jeton non résolu).
- Puces des clients récents (`clients.listRecent` est livrée en PR A).
- Regroupement « Par client ».

La PR B part de `main` après la fusion de la PR A. Ses scénarios QA : 2, 4, 5, 6 et la partie « Par client » du 7. Les autres scénarios sont ceux de la PR A.

## Décisions de relecture, 02/12
- **Q1 — Catégories de départ.** Bouton « Créer les catégories de départ » dans l'écran vide de Réglages > Catégories ; le seed appelle la même fonction et crée les listes de Nexxia et de Trustup à la fusion (voir « Catégories de départ »).
- **Q2 — Catégories côté Privé.** Refus gardé (`category_private_context`).
- **Q3 — Puces et pastille Client côté Privé.** Pastille Client toujours visible, puces récentes côté Pro seulement.
- **Q4 — Après l'ajout.** Client et espace gardés, catégorie vidée.
- **Q5 — Catégorie d'une sous-tâche.** Pas d'héritage.
- **Q6 — Filtres dans l'adresse.** Client et catégorie dans l'adresse. L'adresse ne lit ni n'écrit les cookies de côté et d'espace. Changer de côté ou d'espace ne modifie l'adresse que pour retirer un filtre devenu incompatible (décision CTO du 2026-12-03).
- **Q7 — Ordre des catégories.** Monter / Descendre.
- **Q8 — Assistant.** Il lit les clients et crée des tâches pour un client existant ; pas de création de client en tranche 1.
- **Q9 — Nom de client.** Unique dans le workspace, tous espaces confondus.
- **Q10 — Tableau de bord.** Client et catégorie en légende des tuiles « To-do pro » et « Aujourd'hui », même légende que la liste.

Corrections du CTO intégrées : correspondance exacte qui est aussi un préfixe (« Syntaxe »), espace qui suit le client dans `tasks.update` (« Modèle de données »), nom pris par un élément archivé et aucun nom dans les traces (« Registre d'actions »), comparaison SQL et JS (« Syntaxe »), noms e2e à suffixe unique (« Scénarios »), livraison en deux PR.
