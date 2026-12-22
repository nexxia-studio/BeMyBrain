# Diagnostic : lenteur des e2e du kanban en CI (2026-12-22, lecture seule)

Refs BRAIN-123. Aucun correctif, aucun délai modifié, aucune suite relancée pour ce diagnostic.

## Réponse

**Les 20 à 25 s de plus viennent de la distance entre la machine de GitHub et la base.** La base Neon et Neon Auth sont à Francfort. GitHub tire au sort la région de chaque part : côte est, centre ou côte ouest des États-Unis. Un « jour lent » est un jour où la part 1 tombe sur la côte ouest.

- Une écriture du kanban, avec le nouveau rendu de la page, enchaîne environ **46 allers-retours** l'un après l'autre avec Francfort. Un chargement de `/tasks` en enchaîne environ 25.
- 60 ms de plus par aller-retour (ouest contre est, ordre de grandeur) font donc environ 2,8 s de plus par écriture et 1,5 s par page.
- Sur 25 parts 1 : **8 rouges sur 8 sur la côte Pacifique** (`westus`, `westus2`, `us-west-2`), **1 rouge sur 16 à l'est et au centre** (`listes-envies:569`, sans rapport, corrigé par la #48).
- Cas limite : `westus3` (Arizona), 1 part 1, verte, avec 2 à 6 s de marge sur ces trois tests (run 51186255063).
- En local, ajouter cette seule distance fait échouer les trois mêmes tests, sur la même machine et le même code.

## Part du temps en plus

Mesurée sur les 25 tests du kanban verts dans les deux runs 50994080530 (ouest) et 51013212777 (est), même code (`fd720b2`) : 634 s à l'est, 312 s de plus à l'ouest.

| Cause                                               | Part du surcoût                  | Statut                          |
| --------------------------------------------------- | -------------------------------- | ------------------------------- |
| Attente des actions du serveur et du rendu qui suit | 60 % (188 s)                     | prouvé                          |
| Chargements et rechargements de page                | 40 % (125 s)                     | prouvé                          |
| File d'attente des actions                          | 0 % sur `:166`, `:508` et `:798` | prouvé en local, probable en CI |
| Machine (navigateur, processeur)                    | 0 % (−1,6 s)                     | prouvé                          |

Les deux premières lignes ont la même origine : la distance.

## 1. Les tentatives ratées

### Limite de la source

`reseau.txt` ne note que les requêtes en erreur ou dont la réponse met plus de 5 s à commencer (`isNotable`, `e2e/network-summary.ts`). **Il ne donne donc ni le nombre de Server Actions, ni leur durée médiane ou maximale, ni la file d'attente.** On sait seulement qu'aucune réponse n'a mis plus de 5 s à commencer dans les 15 tentatives.

Les rapports Playwright (blobs) comblent ce manque pour 50994080530. Ils n'existent pas pour les deux parts coupées à 50 min (51109965610 et la suite du 21/12, 50762239472).

### Répartition mesurée (blobs, ordinateur)

| Test   | Run et région      | Total        | Gestes et écran | Pages  | Actions et rendu |
| ------ | ------------------ | ------------ | --------------- | ------ | ---------------- |
| `:166` | 51013212777, est   | 44,0 s       | 2,8 s           | 6,1 s  | 34,9 s           |
| `:166` | 50994080530, ouest | 67,3 s       | 2,7 s           | 9,2 s  | 55,2 s           |
| `:508` | 51013212777, est   | 42,2 s       | 1,2 s           | 11,7 s | 29,1 s           |
| `:508` | 50994080530, ouest | 64,2 s       | 1,1 s           | 18,9 s | 44,1 s           |
| `:798` | 51013212777, est   | 40,9 s       | 2,9 s           | 12,8 s | 25,1 s           |
| `:798` | 50994080530, ouest | coupé à 60 s | 2,8 s           | 20,4 s | 38,2 s           |

Dernier run, 51186255063 (`westus3`), tout vert mais au bord du délai :

| Test   | Ordinateur | Mobile | Délai |
| ------ | ---------- | ------ | ----- |
| `:166` | 64,0 s     | 66,7 s | 70 s  |
| `:508` | 59,1 s     | 60,6 s | 65 s  |
| `:798` | 56,7 s     | 57,9 s | 60 s  |

Attentes du serveur vues par le test, pour `:166` ordinateur : médiane 2,3 s et maximum 4,8 s à l'est, 3,7 s et 6,8 s à l'ouest. Chargement de page médian : 3,0 s à l'est, 4,6 s à l'ouest. Mobile : mêmes ordres de grandeur.

### Rythme de chaque tentative ratée (`reseau.txt`)

« Écart médian » : temps entre deux nouveaux rendus de la page, soit à peu près une étape complète du test (ouvrir, saisir, enregistrer, afficher).

| Run         | Test                       | Requêtes | Signalées | Écart médian |
| ----------- | -------------------------- | -------- | --------- | ------------ |
| 51109965610 | `:798` ordinateur, essai 2 | 207      | 0         | 8,1 s        |
| 51109965610 | `:798` ordinateur, essai 3 | 207      | 0         | 8,2 s        |
| 51109965610 | `:798` ordinateur, essai 1 | 209      | 0         | 8,0 s        |
| 51109965610 | `:166` ordinateur, essai 2 | 103      | 0         | 10,5 s       |
| 51109965610 | `:166` ordinateur, essai 3 | 104      | 0         | 11,1 s       |
| 51109965610 | `:166` ordinateur, essai 1 | 104      | 0         | 11,1 s       |
| 51109965610 | `:166` mobile, essai 2     | 102      | 0         | 11,3 s       |
| 51109965610 | `:166` mobile, essai 3     | 102      | 0         | 11,2 s       |
| 51109965610 | `:166` mobile, essai 1     | 100      | 0         | 10,6 s       |
| 51109965610 | `:508` ordinateur, essai 2 | 217      | 0         | 8,6 s        |
| 51109965610 | `:508` ordinateur, essai 3 | 219      | 0         | 8,4 s        |
| 51109965610 | `:508` ordinateur, essai 1 | 221      | 0         | 8,6 s        |
| 51109965610 | `:508` mobile, essai 2     | 211      | 0         | 8,7 s        |
| 51109965610 | `:508` mobile, essai 3     | 219      | 0         | 8,2 s        |
| 51109965610 | `:508` mobile, essai 1     | 219      | 0         | 8,0 s        |
| 50994080530 | `:798` ordinateur, essai 2 | 213      | 0         | 7,9 s        |
| 50994080530 | `:798` ordinateur, essai 3 | 215      | 0         | 7,8 s        |
| 50994080530 | `:798` ordinateur, essai 1 | 212      | 0         | 7,9 s        |
| 50994080530 | `:798` mobile, essai 2     | 211      | 0         | 8,0 s        |
| 50994080530 | `:798` mobile, essai 3     | 207      | 0         | 7,9 s        |
| 50994080530 | `:798` mobile, essai 1     | 213      | 0         | 8,1 s        |
| 50994080530 | `:508` mobile, essai 2     | 219      | 0         | 8,0 s        |
| 50994080530 | `:508` mobile, essai 3     | 219      | 0         | 8,0 s        |
| 50994080530 | `:508` mobile, essai 1     | 219      | 0         | 7,5 s        |
| 50762239472 | `:798` ordinateur, essai 2 | 466      | 1         | 7,6 s        |
| 50762239472 | `:798` ordinateur, essai 3 | 464      | 1         | 7,7 s        |
| 50762239472 | `:798` ordinateur, essai 1 | 429      | 0         | 8,2 s        |
| 50762239472 | `:508` mobile, essai 2     | 455      | 0         | 7,7 s        |
| 50762239472 | `:508` mobile, essai 3     | 455      | 0         | 7,9 s        |
| 50762239472 | `:508` mobile, essai 1     | 385      | 1         | 8,2 s        |

Le rythme est le même dans les trois runs, tous trois à l'ouest. Les tentatives du 21/12 comptent plus de requêtes : leur ménage passait encore par l'interface (avant BRAIN-125).

## 2. Les mêmes tests en local

Build de production de `980c878`, base `dev` (hôte vérifié avant), aucune trace Playwright, journal réseau complet. Aller-retour réel entre le Mac et Francfort : 19 ms. « Distance simulée » : chaque arrivée de données de la base et de l'auth est retardée. Ordinateur, un passage par condition.

| Test   | Sans retard  | +80 ms       | +140 ms                   |
| ------ | ------------ | ------------ | ------------------------- |
| `:166` | 12,6 s, vert | 46,2 s, vert | **délai de 70 s dépassé** |
| `:508` | 11,7 s, vert | 44,5 s, vert | **délai de 65 s dépassé** |
| `:798` | 11,9 s, vert | 43,8 s, vert | **délai de 60 s dépassé** |

+80 ms redonne les durées de la côte est (41 à 44 s), +140 ms celles de la côte ouest.

| Requête (durée complète, médiane) | Sans retard | +80 ms | +140 ms | Allers-retours déduits |
| --------------------------------- | ----------- | ------ | ------- | ---------------------- |
| `tasks.create` et rendu           | 0,95 s      | 4,81 s | 7,46 s  | 46                     |
| `tasks.move` et rendu             | 1,10 s      | 5,46 s | 8,61 s  | 54                     |
| `tasks.update` et rendu           | 0,90 s      | 4,60 s | 7,20 s  | 45                     |
| Préférence d'affichage et rendu   | 0,73 s      | 3,69 s | 5,81 s  | 36                     |
| Chargement de `/tasks`            | 0,51 s      | 2,52 s | 3,95 s  | 25                     |
| Chargement de `/tasks/<id>`       | 0,53 s      | 2,86 s | 4,43 s  | 28                     |

Allers-retours déduits : durée ajoutée divisée par le retard ajouté (140 ms). C'est une déduction, pas un comptage.

Répartition de `:166` à +140 ms : actions 57,8 s, documents 8,8 s, autres requêtes 0,5 s, aucune requête en cours 2,9 s. Aucune action n'est partie dans les 30 ms qui suivent la fin d'une autre : pas de file.

## 3. La machine et Neon

| Étape (médiane, 26 suites) | Est  | Centre | Ouest    |
| -------------------------- | ---- | ------ | -------- |
| `pnpm install`             | 3 s  | 3 s    | 3 s      |
| Construire l'app           | 34 s | 33,5 s | **29 s** |
| Installer Chromium         | 10 s | 11 s   | 12 s     |
| Créer la branche Neon      | 22 s | 22 s   | 23 s     |
| Migrer la branche          | 2 s  | 2 s    | 2 s      |

- Les machines de l'ouest ne sont pas saturées : elles construisent l'app un peu plus vite, et les gestes du navigateur y durent autant.
- Même image de machine dans les runs comparés (`20261214.36.1`).
- Neon, 250 dernières opérations (22/12) : aucune en échec ; création de branche 0,4 s, réveil du calcul 1,1 s en médiane, 5,3 s au plus. Le réveil a lieu avant les tests.
- Calcul Neon : 0,25 unité fixe sur toutes les branches, `dev` comprise. Hors allers-retours, il reste environ 0,06 s par création de tâche (0,95 s moins 46 × 19 ms) : aucun signe de saturation.
- Non vérifié : la charge processeur des calculs Neon éphémères, supprimés avec leur branche.

### Les « vagues » de BRAIN-123 s'expliquent

| Nuits de `main` | Région de la part 1                                                        | Part 1 |
| --------------- | -------------------------------------------------------------------------- | ------ |
| 11, 12 et 13/12 | `westus2`, `us-west-2`, `westus2`                                          | rouge  |
| 14 au 19/12     | `eastus2`, `centralus`, `eastus`, `northcentralus`, `eastus3`, `centralus` | verte  |
| 20 et 21/12     | `westus`, `westus2`                                                        | rouge  |

Le ticket avait écarté l'environnement en comparant l'image et les versions. La région n'avait pas été regardée.

## 4. Lectures et écritures, et gain de BRAIN-124

| Test   | Écritures                            | Préférences d'affichage | Lectures par Server Action | Départs juste après une autre action |
| ------ | ------------------------------------ | ----------------------- | -------------------------- | ------------------------------------ |
| `:166` | 7 (4 `create`, 3 `move`)             | 2                       | **0**                      | 0                                    |
| `:508` | 5 (3 `create`, 1 `update`, 1 `move`) | 2                       | **0**                      | 0                                    |
| `:798` | 6 (4 `create`, 2 `update`)           | 0                       | **0**                      | 0                                    |

**Gain de BRAIN-124 sur ces trois tests : 0 s.** Le tableau est lu par le rendu de la page, pas par `tasks.listBoard`. BRAIN-124 garde son intérêt là où un sélecteur lit pendant qu'on écrit (`todo-parente`, pastilles Client et Catégorie), non mesuré ici.

## 5. Durée des parts

Depuis la fusion de #37 (2026-12-22, 07 h 22), étape « E2E ordinateur et mobile » seule :

| Run         | Part 1                        | Part 2               | Part 3                 | Part 4          |
| ----------- | ----------------------------- | -------------------- | ---------------------- | --------------- |
| 50994080530 | 46,1 min, ouest, rouge        | 22,1 min, centre     | 46,6 min, ouest, rouge | 25,7 min, ouest |
| 51013212777 | 26,4 min, est, rouge          | 20,0 min, est, rouge | 28,4 min, centre       | 18,5 min, est   |
| 51109965610 | 50 min (coupée), ouest, rouge | 21,9 min, centre     | 28,6 min, centre       | 18,6 min, est   |
| 51186255063 | 36,7 min, `westus3`, verte    | 27,2 min, ouest      | 24,8 min, est          | 18,7 min, est   |

**La part 1 est un peu trop chargée, mais ce n'est pas la cause.** Tests verts seuls du run 51013212777 : 24,8 min pour la part 1, 16,4 pour la 2, 28,9 pour la 3 (centre, soit environ 23 min à l'est), 20,1 pour la 4. Moyenne ramenée à l'est : environ 21 min ; la part 1 est 17 % au-dessus.

`e2e-parts.json` annonce 1 550 s pour chaque part, mais ses durées ont vieilli : `listes-partage` noté 678 s contre 288 mesurées, `effets-de-verre` 536 contre 300, `todo-pro-selecteurs` 420 contre 665, `todo-pro-gestion` 240 contre 344. `todo-kanban` est juste (742 contre 765).

Les 15 tentatives ratées de 51109965610 ont coûté à elles seules environ 16 min : c'est ce qui a mené la part à sa limite.

## Remèdes demandés, classés

| Rang | Remède                  | Effet sur les trois tests à l'ouest                                                           | Effet sur la part 1 à l'ouest               | Avis                                                                               |
| ---- | ----------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------- |
| 1    | Délais                  | passent si le délai couvre l'ouest : il faut 57 à 70 s, donc environ 80 à 90 s avec une marge | jusqu'à −16 min (plus de tentatives ratées) | Seul des quatre à supprimer ces rouges. Il masque la distance, il ne la réduit pas |
| 2    | Rééquilibrage des parts | 0 s                                                                                           | environ −5,5 min                            | Utile contre la coupure à 50 min, sans effet sur les échecs                        |
| 3    | Calcul Neon plus gros   | moins de 1 s par test                                                                         | moins de 1 min                              | Écarté : le calcul n'est pas le frein                                              |
| 4    | BRAIN-124               | 0 s                                                                                           | non mesuré, faible                          | À garder pour l'app, pas pour ce problème                                          |

`budget()` prend 5 fois la durée locale. Le rapport réel à l'ouest est de 5,3 à 5,5.

## Remède de fond, hors liste

**Rapprocher les tests de la base** : c'est la seule piste qui agit sur la cause. À titre d'ordre de grandeur, ces tests durent 12 à 17 s à 19 ms de Francfort, contre 60 à 70 s depuis la côte ouest.

- Machine de CI en Europe, ou base de test aux États-Unis. Faisabilité et prix non vérifiés.
- Réduire les 46 allers-retours par écriture (requêtes groupées ou menées en parallèle). Cela profiterait aussi à l'app, mais peu en production, où Vercel et Neon sont tous deux à Francfort.

## Prouvé et probable

**Prouvé**

- La part 1 est rouge à chaque passage sur la côte Pacifique (8 sur 8), presque jamais à l'est et au centre (1 sur 16).
- Le même code prend 1,48 fois plus de temps à l'ouest (70 tests de la part 1, médiane) ; les gestes du navigateur, eux, ne changent pas.
- La distance seule suffit à reproduire les échecs en local.
- Aucune lecture ne passe par une Server Action dans ces trois tests.

**Probable**

- L'aller-retour réel depuis GitHub est d'environ 100 ms à l'est et 160 ms à l'ouest : valeurs qui reproduisent les durées, non mesurées sur les machines.
- Pas de file d'attente en CI : vu en local seulement, mais le test attend chaque réponse avant l'action suivante.
- Les gains du rééquilibrage et des délais sont des calculs, pas des essais.

**Limites** : un seul passage par distance simulée, sur ordinateur ; pas de blob pour les parts coupées ; régions lues dans l'en-tête des journaux de GitHub ; une seule part 1 observée en `westus3`. Le run 48595773152 (part 1 arrêtée avant les tests) et le run ciblé 49854531377 sont exclus.
