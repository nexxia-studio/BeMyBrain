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
