# QA — Ménage des e2e en un seul lot (BRAIN-125)

Joué le 2026-12-21, en local, `next start`, base `dev` (hôte vérifié avant, production exclue). Aucune trace Playwright produite.

## 1. Durée du ménage, avant et après
Chaque Server Action retardée de 3 à 6 s par une fixture temporaire, retirée avant de pousser. Durée de `cleanUp` seule.

| Scénario (`todo-kanban-glisser.spec.ts`) | Avant | Après | Test |
| --- | --- | --- | --- |
| :640 | 5 tâches, 32,5 s | 5 tâches, 0,9 s | vert |
| :690 | 5 tâches, 29,1 s | 5 tâches, 0,8 s | vert |
| :728 | 6 tâches, 38,9 s | 5 tâches, 0,9 s | vert |

Avant : environ 6,3 s par tâche, soit environ 150 s pour 24 tâches (calculé, non joué), au-delà des 120 s de la fixture.

## 2. Délai de `tidy` : 120 s → 60 s
Lots créés en base puis passés à `trashTasks` : 1 tâche 0,4 s ; 6 tâches 0,8 s ; 24 tâches 2,6 s ; 25 tâches 2,6 s. Balayage sans reste : 0,3 s.
La base de CI est jusqu'à 5 fois plus lente (`docs/gotchas.md`) : environ 13 s pour 24 tâches. **Mesuré en CI** (run 50925500424, étapes « Fixture tidy » des rapports) : 12,4 s au plus, sur :640, :690 et :728. Mesure faite sur un seul run : 60 s gardent une marge pour les vagues lentes de Neon.

## 3. Requête de contrôle
Après chacun des trois ménages, tâches actives du compte e2e : 0 avec la marque du test, 0 avec le préfixe `KBe2e`.

## 4. Tous les e2e qui utilisent le ménage (ordinateur et mobile, sans retard, sans nouvelle tentative)
96 verts, 4 rouges, aucun dans le ménage. Les quatre mêmes échouent avec l'ancien ménage (rejoué le même soir) :
- `todo-aujourdhui.spec.ts:53` (2 projets) : deux tâches en retard du 2026-11-21 restent dans le compte e2e de `dev`.
- `effets-de-verre.spec.ts:171`, tableau de bord (2 projets) : première tuile décalée de 5 à 12 px.

Sept tâches de novembre restent dans ce compte (2026-11-20 au 27). Aucune ne vient de ce lancement ; elles n'ont pas été touchées.
La corbeille par l'interface reste testée par `todo-sous-taches-corbeille.spec.ts` (non modifié).

## 5. Suite locale et suite complète en CI
- `pnpm lint`, `pnpm typecheck` : verts.
- `pnpm test` : 5815 verts, 3 rouges. L'inventaire des pools (corrigé, voir la spec, choix 9) et deux tests de concurrence de `tests/db/guest-write.test.ts`, verts seuls (27 sur 27). L'un des deux échoue aussi sur `main` (run 50909796346).
- CI de la PR (run 50919175540) : verte, tests sur base éphémère et smoke e2e compris.

## 6. Suite complète `e2e-complet` (run 50925500424, jouée une seule fois, 2026-12-21 23:29 UTC)
Les 4 parts sont vertes. Aucun échec définitif, aucun dépassement de `tidy`.

| Part | Résultat | Durée du job |
| --- | --- | --- |
| 1 | 61 verts | 21 min 52 s |
| 2 | 51 verts, 1 instable | 23 min 37 s |
| 3 | 59 verts, 1 instable | 34 min 16 s |
| 4 | 63 verts, dont :640, :690, :728 du premier coup | 30 min 36 s |

Instables (échec, puis vert à une nouvelle tentative), dans deux fichiers des listes qui n'utilisent pas ce ménage :
- `listes-partage.spec.ts:281` (ordinateur) : déjà instable sur `main` (runs 50252335391 et 50598431075).
- `listes-courses.spec.ts:643` (mobile) : échec dans le nettoyage propre aux Courses. Pas vu dans les 4 dernières suites de `main` : nouveau à surveiller.

Référence, dernière suite de `main` (run 50762239472) : rouge, avec un dépassement de `tidy` à 120 s et deux tests de `todo-kanban.spec.ts` (:280, :795) en échec au moins une fois. Les deux sont verts du premier coup ici.
