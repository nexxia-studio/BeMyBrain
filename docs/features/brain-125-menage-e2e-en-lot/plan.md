# Plan — Ménage des e2e en un seul lot (BRAIN-125)

**Spec** : `spec.md` · **Branche** : `brain-125-menage-e2e-en-lot` · **Créé le** : 2026-12-21

## Tâches
- [ ] **1. Écrire le ménage en base (`e2e/task-cleanup.ts`)** [security]
  - Fichiers : `e2e/task-cleanup.ts`, `tests/e2e/task-cleanup.test.ts`, `tests/e2e/task-cleanup-db.test.ts`
  - Tests d'abord : gardes (production, rôle, compte), lot (inconnue, déjà jetée, famille, échec isolé), balayage (deux côtés, statuts, sous-tâche sans échéance, texte littéral, autre workspace)
  - Fini quand : tests verts sur la branche de test, reviewer OK, puis `security-auditor` OK
- [ ] **2. Brancher `trashTasks`, `sweepTasks` et la fixture `tidy`**
  - Fichiers : `e2e/todo.ts`, `e2e/todo-kanban-shared.ts`, `docs/gotchas.md`
  - Signatures inchangées, aucun fichier de specs modifié ; commentaires devenus faux corrigés ; délai de `tidy` d'après la mesure
  - Fini quand : :640, :690, :728 verts avec le retard temporaire, requête de contrôle à zéro, retard retiré
- [ ] **3. Preuves** : `qa-report.md`, suite complète locale (`pnpm test`, `lint`, `typecheck`), PR, étiquette `e2e-complet` une seule fois

## Corrections QA

## Terminé
