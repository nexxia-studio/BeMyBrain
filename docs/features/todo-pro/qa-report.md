## QA — todo-pro (PR A) — 2026-12-07
SHA testé : `dc7e2ff` · URL : http://localhost:3107 (next start, base `dev`) · compte e2e dédié · suffixe de test `qa41627`.
Outil : script Playwright (la CLI `playwright-cli` n'est pas installée), mobile 390x844, bureau 1280x800.

| # | Scénario | Résultat | Preuve |
|---|---|---|---|
| 1 | Clients et marques (mobile) | PASS | `captures/s01-clients-marques-mobile.png` : HElo Cosmetics + Gemology, Origine, Ouate en retrait (60 px contre 35 px) |
| 3 | Saisie par sélecteurs (mobile, adaptation PR A : sélecteur Client, section Récents) | PASS | `s03-selecteurs-gemology-support-mobile.png` ; pastilles Espace Nexxia / Client Gemology / Catégorie Support ; après ajout : client et espace gardés, catégorie vidée (Q4) ; légende « Gemology · Support » dans la liste |
| 7 | Filtres liste et tableau (hors « Par client ») | PASS | `s07-filtre-client-categorie-mobile.png`, `s07-tableau-seo-mobile.png` |
| 8 | Catégories d'un espace (mobile) | PASS | `s08-categories-trustup-mobile.png`, `s08-menu-categorie-trustup-mobile.png` |
| 9 | Changer d'espace (bureau) | PASS | `s09-changement-espace-bureau.png` |
| 10 | Archiver un parent (mobile) | PASS | `s10-parent-archive-legendes-mobile.png`, `s10-detail-gemology-archive-mobile.png`, `s10-desarchive-marques-mobile.png` |
| 11 | Langue (anglais, puis retour en français) | PASS | `s11-categories-anglais-mobile.png`, `s11-todo-pro-anglais-mobile.png`, `s11-detail-message-anglais-mobile.png` |

Résumé des constats par scénario :
- 1 : HElo Cosmetics créé dans Nexxia, les trois marques avec parent. Message « Donne un nom. » : affiché au clic sur Créer avec un nom vide, disparaît dès la première lettre tapée (formulaire client et feuille catégorie).
- 3 : le menu Client montre les sections Récents / Nexxia / Trustup.
- 7 : filtre HElo Cosmetics = tâches de Gemology (2) et d'Origine (1), pas celle de Lumen ; adresse `?client=<id>` ; retrait du filtre = 5 tâches ; Client HElo + Catégorie SEO = 1 tâche (Corriger balises), gardé après rechargement (`?client=…&category=…`). Tableau : Catégorie SEO = seules les 2 cartes SEO ; SEO + Lumen = 1 carte.
- 8 : « Créer les catégories de départ » du segment Trustup a proposé et créé Modifs post-prod, Process et automatisation, Ticketing. Facturation ajoutée (en fin de liste), montée au-dessus de Ticketing, Process archivé. Le menu Catégorie avec un client Trustup montre Modifs post-prod, Facturation, Ticketing ; la recherche « se » donne « Aucune catégorie « se » » (pas de SEO de Nexxia). La partie « #se » (syntaxe) est en PR B, non jouée.
- 9 : espace passé à Trustup : Client et Catégorie à « Aucun/Aucune », message « Client retiré : il appartient à Nexxia · Catégorie retirée : elle appartient à Nexxia », état gardé après rechargement.
- 10 : archivé : HElo, Gemology, Origine, Ouate absents de la liste Clients, du filtre, du menu Client de l'ajout rapide et de la recherche « gem ». Le détail de la tâche affiche « Gemology qa41627 (archivé) ». Désarchivé : les trois marques reviennent, dans la liste, le filtre et l'ajout rapide.
- 11 : anglais : en-tête (Personal / Work), Clients, Categories, menus (Move up / Move down / Archive), filtres (Client: All, Category: All, No client, No category, Manage clients), ajout rapide, détail et message d'espace (« Client removed: it belongs to Nexxia · Category removed… »), message de nom vide « Add a name. ». « Modifs site », « Développement », les noms de clients restent intacts. Langue remise en français (vérifié, `aria-pressed` sur Français).

### Diagnostic ouvert du scénario 7 : hauteur de la tuile « Sans échéance » (mobile, filtre Client HElo puis Catégorie SEO)
- Avant tout filtre (5 tâches) : 416 px.
- Après le filtre Client seul (3 tâches) : 272 px ; juste après le choix de la catégorie SEO (~60 ms) : 272 px (l'ancien contenu est encore là).
- 1 s après : 128 px, une carte, aucun vide : la capture `s07-filtre-client-categorie-mobile.png` montre la carte à sa place sous l'en-tête de tuile. Aucune ligne fantôme ni capture trop tôt côté mesure.
- Échantillonnage à chaque frame (une seconde passe) : 3 cartes jusqu'à ~300 ms après le clic (décalage de la première carte de 46 à 54 px pendant ce temps, animation de sortie), puis saut direct à 1 carte, 128 px, décalage 46 px. Stable ensuite (mesure à 2,5 s : 128 px). Rien à signaler à 1 s.

### Console et réseau
Aucune erreur ni avertissement console, aucune requête 4xx/5xx sur : /settings/clients, /settings/categories, /tasks (liste et tableau, filtres), détail de tâche, ajout rapide, /settings, /trash, en français et en anglais.

### Échecs détaillés
Aucun.

### Hors spec mais observé
- Première ouverture du menu Client de l'ajout rapide : « Chargement des clients… » pendant plus de 600 ms (visible à 2,5 s seulement sur un `next start` local). À surveiller sur iPhone en 4G.
- Dans la feuille « Nouveau client », `getByLabel("Client parent", { exact: true })` ne trouve pas le menu avec mon script, alors que `getByRole("combobox")` le trouve et que l'arbre d'accessibilité le nomme « Client parent » (même version qui passe en e2e ?). Pas de défaut visible pour un utilisateur ; à garder en tête si un e2e devient instable.
- La légende des lignes de la liste ne porte pas « (archivé) » pour un client archivé (elle dit « Gemology qa41627 ») ; la spec ne le demande que dans le détail (« Détail d'une tâche », ligne 187), où c'est bien fait. Scénario 10 lu dans ce sens : PASS.
- Côté Pro, la barre d'onglets n'a pas « Listes » (comportement observé en français et en anglais, supposé voulu).

### Nettoyage et état laissé en base
- Tâches créées (5, dont 1 déplacée dans Trustup) : à la corbeille (5 visibles dans /trash). Aucune tâche active restante côté Pro ni Privé avec le suffixe. Pas de suppression définitive dans l'interface : elles restent en corbeille.
- Clients créés : HElo Cosmetics qa41627 (avec Gemology, Origine, Ouate), Lumen qa41627, Atelier Trustup qa41627 : archivés, restent en base (pas de DELETE).
- Catégories : Facturation (Trustup, créée par le scénario 8) archivée, reste en base. Les 3 catégories de départ de Trustup (créées par le bouton) sont actives, « Process et automatisation » désarchivée après le scénario. Les 5 catégories de Nexxia (SEO, Modifs site, Développement, Support, Admin) sont désarchivées et actives.
- Langue : français.
- Scripts et état de session de test : hors dépôt (dossier temporaire de session). Seul `docs/features/todo-pro/captures/` (13 PNG, sans identifiant visible) est ajouté.

## Critique design (avant le QA, 2026-12-07)
- Détecteur Impeccable : 0 constat sur 10 cibles (clients, ajout rapide, réglages, tâches). Superposition navigateur non jouée.
- Revue de design : 27/40 (Operate). Anti-slop : aucun motif.
- Corrigé : « Créer » avec un nom vide ne disait rien → « Donne un nom. » sous le champ (formulaire client, feuille catégorie), effacé à la saisie (`31954fc`, `dc7e2ff`).
- Écarté après relecture : décalage du menu de ligne des catégories (déjà sous le bouton, sans effet) ; troncature des noms du menu Client (les lignes font déjà 44 px, et la troncature cachait le parent sur iPhone, où `title` ne s'affiche pas).
- Vide au-dessus d'une carte filtrée (capture d'une première passe) : non reproduit au QA. Hauteur de la tuile mesurée à 416 px avant filtre, 272 px après le filtre Client, 128 px une seconde après le filtre Catégorie. La capture avait été prise pendant la sortie animée des lignes.
- Laissés en l'état (décisions de la spec ou à trancher avec Antoine) : puces de filtres actives en plus des valeurs dans les menus ; bascule Privé affichée dans les Réglages ; « Récents » et la section d'espace répètent un même client.

## QA — todo-pro (PR B) — 2026-12-23
SHA testé : `6866c2e` · URL : http://localhost:3217 (app déjà servie, base `dev`) · compte e2e (session des e2e) · suffixe de test `qab`.
Outil : scripts Playwright (Chromium, viewport tactile en mobile ; pas d'iPhone réel), mobile 390x844, bureau 1280x800.
Noms : clients « HElo Cosmetics qab », « Gemologyqab », « Origineqab », « Lumenqab » ; catégories « SEO qab » et « Modifs site qab » (aucune catégorie Nexxia n'était active au départ).

| # | Scénario | Résultat | Preuve |
|---|---|---|---|
| 2 | Saisie par syntaxe (mobile) | PASS | `b-s02-menu-client-mobile.png`, `b-s02-message-pro-mobile.png`, `b-s02-puces-mobile.png`, `b-s02-apres-ajout-mobile.png`, `b-s02-liste-nexxia-mobile.png` |
| 4 | Client inconnu (bureau, variante Échap) | PASS | `b-s04-jeton-inconnu-bureau.png`, `b-s04-corrige-puce-bureau.png`, `b-s04-echap-desarme-bureau.png` |
| 4m | Variante mobile « Garder « @gemolgy » comme texte » | PASS | `b-s04-jeton-inconnu-mobile.png`, `b-s04-garder-texte-mobile.png` |
| 5 | Créer un client depuis la saisie (mobile) | PASS | `b-s05-menu-creer-mobile.png`, `b-s05-etape-creer-mobile.png`, `b-s05-puce-lumen-mobile.png`, `b-s05-reglages-clients-mobile.png` |
| 6 | Palette (bureau, ⌘K) | PASS (origine `palette` non vérifiée) | `b-s06-palette-bureau.png`, `b-s06-liste-bureau.png` |
| 7 | Partie « Par client » (mobile) | PASS | `b-s07-par-client-mobile.png` |

Captures dans `docs/features/todo-pro/captures/`.

Constats :
- 2 : depuis Privé, « @gem » propose « Gemologyqab · HElo Cosmetics qab » ; « #se » propose « SEO qab » ; puces dans le champ ; pastille Nexxia et « Tâche côté Pro · Nexxia » (le message s'efface à la frappe suivante). Après ajout : client gardé, catégorie vidée. Liste Pro filtrée Nexxia : légende « Gemologyqab  SEO qab » (espacée, sans « · », comme en PR A).
- 4 : « @gemolgy » + Entrée : aucune tâche, message affiché, pas de ligne « Aucun client » dessous. Correction sur place : le menu reste ouvert, correspondance exacte en surbrillance, Entrée pose la puce. Échap désarme sans fermer ; la tâche est créée avec « @gemolgy » dans son titre, sans client.
- 4m : bouton de 44 px de haut, focus gardé sur le champ, jeton désarmé, tâche créée sans client.
- 5 : « Créer le client « Lumenqab » » jamais présélectionné (Entrée seule affiche le message, rien ne se crée) ; Nexxia et « Aucun » préremplis ; double clic sur « Créer » = un seul client, visible dans Réglages > Clients.
- 6 : « @origineqab » + espace, « #modifs » choisi dans la liste, « Ajouter la tâche « Changer le bandeau qab » · Origineqab · Modifs site qab » ; double clic = une seule tâche, avec client et catégorie. Aucun écran n'affiche l'origine et la base n'a pas été lue (l'e2e la vérifie).
- 7 : « HElo Cosmetics qab » avant « Lumenqab », « Sans client » en dernier ; gardé après rechargement ; section repliable ; interrupteur absent en tableau et côté Privé, état retrouvé au retour. Filtres liste et tableau : couverts en PR A, non rejoués.

### Vérifications après la critique
| Point | Résultat | Preuve |
|---|---|---|
| Noms longs à 390 px (client parent et marque d'environ 65 caractères, catégorie de 40) : liste, « Par client », tableau, tableau de bord | PASS : aucune largeur qui déborde (`scrollWidth` = 390) | `b-long-liste-mobile.png`, `b-long-par-client-mobile.png`, `b-long-tableau-mobile.png`, `b-long-dashboard-mobile.png` |
| Palette à 390 px : titre de la ligne d'ajout | PASS : titre entier sur deux lignes ; la légende, elle, est tronquée (voir plus bas) | `b-long-palette-mobile.png` |
| Puces dans le champ, noms longs | PASS : tronquées avec « … », × visible, 44 px, pas de débordement | `b-long-puces-champ-mobile.png`, `b-long-menu-client-mobile.png` |
| Puces récentes | PASS : tap pose, second tap retire ; effacées pendant le menu et le message | `b-long-recents-mobile.png` (noms longs) |
| Jeton inconnu dans la palette (`@` et `#`) | PASS : rien créé, message et « Garder … » | `b-s06-palette-jeton-inconnu-mobile.png` |
| Revérification après `c2cf3fb` : tuile « Tâches pro » à 390 px, client et catégorie longs (défaut « N.. » constaté sur `6866c2e`) ; tableau de bord côté Privé | PASS : pastille « Nexxia » entière, client et catégorie tronqués, aucune largeur qui déborde (Pro et Privé) ; console et réseau : rien ; 1 tâche à la corbeille, 1 client et 1 catégorie archivés en plus | `b-long-tuile-pro-mobile.png` (remplacée) |

Autres cas : état vide (liste Pro sans tâche) correct ; double soumission de l'ajout rapide = une tâche ; retour arrière menu ouvert = tiroir fermé, page précédente ; session expirée à l'envoi = `/login`, rien créé (le texte saisi est perdu).

### Console et réseau
Aucune erreur ni avertissement console, aucune requête 4xx/5xx ni échouée sur les passes terminées (ajout rapide, palette, liste, tableau, tableau de bord, Réglages). Les passes interrompues par une erreur de mon script n'ont pas rendu leur relevé : la console n'est donc pas couverte pour la partie noms longs en liste, « Par client » et légende de la palette (mesures et captures faites).

### Échecs détaillés
Aucun.

### Hors spec mais observé
- Palette à 390 px, noms longs : la légende tient sur une ligne tronquée, la catégorie n'est plus lisible, et elle commence par « · » (`b-long-palette-mobile.png`).
- Deux puces longues empilées dans le champ (ajout rapide et palette) se touchent, sans espace entre elles.
- Étape « Créer le client » ouverte après un envoi refusé : le message « Choisis un client… » et « Garder… » restent au-dessus de l'étape (`b-s05-etape-creer-mobile.png`).

### Nettoyage
7 tâches mises à la corbeille, aucune tâche active `qab` restante. 6 clients et 3 catégories de test archivés (restent en base, pas de DELETE). Catégories Nexxia : aucune active, comme au départ. Trustup non modifié. Les tâches privées préexistantes du compte n'ont pas été touchées.

## Critique design (PR B, avant le QA, 2026-12-22)
- Deux évaluations isolées : revue de design 26/40 (Operate) ; détecteur Impeccable 0 constat sur 13 fichiers, et en navigateur un seul (`overused-font`, Inter : écarté, c'est la police de `DESIGN.md`). Anti-slop : aucun motif.
- Corrigé et relu : nom de client long qui élargissait `/tasks` à 466 px sur 390 (P0, code de la PR A) ; titre caché dans la ligne d'ajout de la palette ; récents qui encombraient le menu et le message ; ligne « Aucun … » en double sous le message ; anneaux rognés et espacements (`78e127d` à `a022150`).
- Laissé à Antoine : client répété en puce, « Récents » et pastille (spec) ; rien n'annonce `@` ni `#` (un signe seul n'ouvre pas de menu, spec) ; noms de clients en capitales dans les en-têtes « Par client » (surtitre de `DESIGN.md`) ; en-têtes « Par client » plus hauts que ceux d'échéance ; puce qui passe la loupe de la palette à la ligne ; compteur de section non annoncé au lecteur d'écran.
