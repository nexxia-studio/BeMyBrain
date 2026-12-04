# Spec — e2e du kanban isolés (BRAIN-102)

**Créée le** : 2026-12-02 · **Statut** : validée (session autonome de nuit) · **Plan** : `plan.md` · **Branche** : `fix/brain-102-kanban-e2e-isoles`

## Objectif
Les e2e du tableau (`e2e/todo-kanban*.spec.ts`) passent dans la suite complète comme seuls : chaque test crée ses données, ne regarde que les siennes, remet à zéro ce qu'il change et nettoie, même en échec. Le scénario 2 est réactivé, `retries: 0` retiré.

## Hors périmètre
- Aucun changement de l'app (`src/`). Aucune migration.
- Pas de rendre la suite complète bloquante (décision d'Antoine, après ce ticket).
- `listes-partage.spec.ts` : PR suivante (BRAIN-107).

## Critères d'acceptation
- [ ] Aucun test de `todo-kanban*.spec.ts` ne suppose une carte, un espace actif, un filtre ou une préférence laissés par un autre test.
- [ ] Tout ce qu'un test crée porte sa marque et est mis à la corbeille après lui, succès, échec ou délai dépassé.
- [ ] `test.fixme` du scénario 2 et `test.describe.configure({ retries: 0 })` retirés.
- [ ] Deux suites complètes vertes de suite (étiquette `e2e-complet`), une à la fois.

## Diagnostic : ce que chaque test suppose de l'état du compte (avant correction)
Lu dans le code au 2026-12-02 (pas de cause ici). « Commun » = vrai pour tous les tests qui appellent `start()`.

**Commun** : (a) compte e2e connecté par `storageState` (repli : vraie connexion) ; (b) `start()` pose par cookies vue, côté, sous-tâches, terminées masquées, Annulée repliée, mais PAS le filtre d'espace (`bmb_contexts_<côté>`) : supposé absent du `storageState` ; (c) restes `KBe2e` balayés une seule fois par processus (variable de module `swept`) ; (d) titres `KBe2e <nom> <suffixe aléatoire>` : le préfixe est commun à tous les tests, aucune marque propre à un test ; (e) liste `created` de module remplie à la main, `trashTasks` en `afterEach` qui puise dans le délai du test ; un id créé par l'ajout rapide mais pas encore noté (échec entre les deux) n'est pas mis à la corbeille ; (f) `retries: 0` dans `todo-kanban.spec.ts` seulement.

| Test | Données créées | Suppose de l'état du compte |
| --- | --- | --- |
| `todo-kanban.spec.ts` — @smoke scénario 1 | 1 carte | colonne « En cours » existe |
| scénario 2 (en `fixme`) | ancre d'ordre + 3 cartes + 1 sous-tâche | clés d'ordre de « À faire » : l'ancre en pose ; sous-tâches affichées (cookie) |
| scénario 2, filtre d'espace (côté Pro) | ancre + 3 cartes (2 dans un espace) | côté Pro a au moins un espace, premier choix de la liste = `menuitemradio.nth(1)` ; aucun filtre d'espace posé au départ |
| @desktop scénario 3 | parente + sous-tâche + 1 carte | bandeau Annulée replié au départ (cookie) ; la carte déposée arrive en tête de « Terminée » quel que soit son contenu (liste bornée à 20) |
| @mobile scénario 3 | 2 cartes | idem ; barre d'onglets défilante |
| @desktop scénario 4 (×2) | 1 carte chacun | réseau : coupé puis rétabli par le test, rétabli aussi au ménage |
| @desktop scénario 5 clavier | 1 carte | au plus 80 arrêts de tabulation depuis le haut de la page jusqu'à la carte : la carte neuve est en haut de « À faire » SEULEMENT si la colonne a déjà des clés d'ordre (sinon rangée par création, en bas) |
| @desktop bandeau Annulée + rechargement | aucune | bandeau replié au départ |
| scénario 7 | parente + 2 sous-tâches, priorité Haute | options « Sous-tâches » et « Masquer les terminées » posées par cookie, puis changées par l'interface |
| @desktop deux dépôts rapides | 2 cartes | colonnes « En cours » et « Backlog » visibles |
| @desktop session expirée | 1 carte | `storageState` : la connexion finale (`finally`) est une vraie connexion (débit Neon Auth) ; ménage fait avec la session rendue |
| bascule de vue | aucune | cookie de vue posé au départ ; vue Tableau en sortie |
| givre de chargement | 1 carte | tableau non vide (message d'état vide absent du givre) |
| Terminée : 20 cartes au plus | aucune | lit le nombre de cartes de « Terminée » (toutes celles du compte) |
| @desktop carte terminée (contraste) | 1 carte Pro, échéance +6 j, priorité 1 | premier espace Pro ; mesure de pixels sur la carte déposée dans « Terminée » |
| carte « priorité seule » | 4 cartes, 2 priorités | titres « courts » sur UNE ligne (longueur de titre), « longs » sur deux ; même colonne, mêmes largeurs |
| @mobile légende longue | 1 carte Pro + sous-tâche | premier espace Pro ; échéance +9 j |
| `todo-kanban-glisser.spec.ts` — D4 souris, D4 doigt (×2), D5 (×3), D6 (×3), empreinte (×N), repos après dépôt/Échap | 1 à 2 cartes | « Terminée » visible à l'écran ; tableau défile ; colonnes de 320 px ; `fillUnstartedUntil` complète « À faire » jusqu'à une hauteur (24 cartes au plus), la hauteur d'un compte neuf est de 2 cartes |
| glisser, « colonnes ouvertes et hautes » (×3) | 2 à 24 cartes | colonne « À faire » assez haute (relue, pas supposée) ; fenêtre 1920 px |
| `todo-kanban-largeur.spec.ts` (×2) | aucune | aucune donnée ; largeur de colonne 320 px |

## Observations (preuves)
- Dernier run rouge de la part 1 (46745088206, 2026-12-01) : 6 échecs sur 59, tous « Test timeout of 60000ms exceeded » (scénario 3 @desktop sur `waitForResponse`, scénario 7 desktop et mobile sur `click`, « priorité seule » sur `page.goto` `ERR_ABORTED` puis ménage en échec, scénario 2 Pro mobile). Aucune assertion de contenu en échec : aucun test n'a vu des données d'un autre.
- Mesure locale du 2026-12-02 (`next start` sur le build de la branche, base de dev) : fichier entier 26 tests verts en 4,1 min ; CI verte du 2026-12-02 (46821770734) : 16,2 min pour les mêmes tests, soit environ 4 fois plus. Tests les plus longs en local (ménage compris) : scénario 2 Pro 18 s, scénario 3 @desktop 17 s, scénario 7 14 à 17 s, « priorité seule » 12 s ; × 4 = 48 à 72 s : ce sont exactement les tests en échec au délai de 60 s.
- Le ménage (`afterEach`) puise dans le délai du test : sur le scénario 2 de 23 s en local, 7,3 s partent à mettre 5 tâches à la corbeille (1,5 s par tâche) ; un test arrêté par le délai n'a plus de budget pour son ménage (« Tâches non mises à la corbeille » dans le run rouge).

## Scénario 2 : pourquoi 76 à 86 s (cause : le test)
Chronométré en local, `next start` : start 3,6 s · ancre d'ordre (`keyUnstartedColumn`) 3,1 s · 3 cartes 1,3 s chacune · sous-tâche 2,1 s · ouverture du tableau 0,8 s · 2 glissers 0,8 s et 0,7 s · rechargement 0,7 s · corbeille de 5 tâches 7,3 s = 23 s. Chaque opération est de l'ordre de la seconde : l'app n'est lente nulle part, le test enchaîne 16 allers-retours serveur et la CI multiplie chacun par 3,5 à 4. Ce que les échecs « différents à chaque essai » ont en commun : des opérations qui dépassent leur propre attente (15 s) quand la base éphémère est chargée. **Décision : test scindé en deux** (ordre gardé au rechargement ; ordre gardé quand les sous-tâches sont masquées puis réaffichées), une création de moins par moitié (la sous-tâche a pour parente la première carte), ménage hors du délai du test. Rien n'est à corriger dans l'app.

## Choix de nuit
1. **Cause : le test, pas l'état du compte.** Le diagnostic ne trouve aucune donnée partagée qui fasse échouer un test ; les tests étaient déjà isolés par titre et par id. Le défaut est le coût (délai de 60 s, ménage dans ce délai). Les corrections de principe demandées (marque propre au test, ménage garanti, filtre remis à zéro) sont faites quand même, parce qu'elles ferment les couplages listés ci-dessus.
2. **Marque en fin de titre** (`KBe2e <nom> <4 derniers car. de l'id du test><horodatage base 36>-<n>`) et non en tête : une marque en tête a fait passer les titres « courts » du test « priorité seule » sur deux lignes (premier essai local rouge, desktop et mobile). `KBe2e` reste en tête : le balayage de départ et celui de fin de test s'y appuient. Le balayage d'un test en échec cherche sa marque dans tout le titre (`sweepTasks(page, prefix, contains)`).
3. **Ménage dans une fixture automatique `tidy` (délai propre de 120 s), pas dans un `afterEach`.** Même garantie (succès, échec, délai dépassé), mais hors du budget du test. Les deux fichiers importent `test` de `todo-kanban-shared.ts`. Ajouts : ids créés par l'ajout rapide sans avoir été notés, balayage de la marque si le test a échoué ou si la corbeille a échoué, `makeSubtask` note la sous-tâche dès sa création.
4. **Filtre d'espace** : cookies `bmb_contexts_*` supprimés dans `start()` ; ils sont déjà propres à chaque contexte de navigateur, jamais en base (`src/lib/preferences.ts`) : un filtre resté sur un test échoué ne peut pas passer au suivant.
5. **Délais** : 60 s gardés. Cinq tests dont la durée locale du corps dépasse 11 s reçoivent `budget(s)` = 5 × leur durée mesurée en local (CI ≈ 4 ×), au moins 60 s. Pas de `test.slow()` global ni de hausse du délai par défaut.
6. **Sous-tâche du scénario 2 = sous-tâche de la première carte** (au lieu d'une parente dédiée) : une création de moins, ordre attendu inchangé (vérifié en local).
7. **`retries: 0` et `fixme` retirés** ; la CI relance donc 2 fois un test en échec (`retries: 2`, `playwright.config.ts`) : un test qui passe au deuxième essai sera marqué « flaky » dans le rapport, pas vert silencieux. À surveiller sur les 2 suites.
8. **`e2e-parts.json` mis à jour** avec la méthode de `e2e-parts.mjs` (blobs du run 46900992002, 4 parts finies) : `todo-kanban.spec.ts` passe de 2500 s (borne basse posée à la main) à 742 s mesurées, `todo-kanban-glisser.spec.ts` 766 → 432 s ; charges par part 2500/1649/1646/1640 → 1288/1292/1292/1290 s. Le test de répartition ne supposait que « un gros fichier indivisible » : il l'applique maintenant seulement si un fichier dépasse la moyenne. Cette répartition a ensuite été revalidée par 2 suites sur le commit final.
9. **Limite connue du filet** : le balayage de marque lit la vue Liste, qui cache les sous-tâches sans échéance (`docs/gotchas.md`) ; une sous-tâche créée mais jamais notée (échec de `addSubtask` après la création) n'est pas rattrapée. `makeSubtask` la note dès son retour : le risque est borné à cette fenêtre.
10. **Serveur local** : mesures faites sur `next start` port 3000 (un `next start` sur 3100 refuse la connexion : origine non approuvée par Neon Auth de dev) ; arrêté en fin de session.

## Validation (commit `132c282`, run 46916529158)
- Tentative 1 : parts 3 et 4 en 422 (plafond de 10 branches Neon, infrastructure). Tentative 2 : part 2 rouge sur `listes-partage.spec.ts` (page invitée, BRAIN-107), kanban vert.
- **Tentatives 3 et 4 : suite complète verte, deux fois de suite**, une seule suite à la fois. Kanban : 30 tests, aucun « flaky ».
- Restes ouverts : `listes-partage.spec.ts` instable (BRAIN-107, traité à part).
