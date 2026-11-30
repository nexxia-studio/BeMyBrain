# Plan — E2E en 4 parties + diagnostic kanban

**Spec** : `spec.md` · **Branche** : `ci/e2e-paralleles` · **Créé le** : 2026-11-30

## Tâches
- [x] **1. [security] Découper e2e-complet.yml en 4 parties** (code et tests unitaires faits ; « run de la PR < 25 min » reste à mesurer sur la PR, aucune exécution réelle faite)
  - Fichiers : `.github/workflows/e2e-complet.yml`, `.github/workflows/e2e.yml`, `scripts/ci/*`, `scripts/ci/workflows.test.ts`, `playwright.config.ts` (reporter blob en CI)
  - Test d'abord : `scripts/ci/workflows.test.ts` : matrice à 4 parts, une branche Neon et un compte par part, suppression des 4 branches, job de fusion, aucun secret en clair
  - Fini quand : tests verts, run de la PR < 25 min
- [ ] **2. Diagnostiquer les 11 échecs de `e2e/todo-kanban.spec.ts` (BRAIN-102)**
  - Fichiers : `docs/features/<dossier>/qa-report.md` ; test seulement si l'app est hors de cause
  - Fini quand : chaque échec classé test/app avec preuve

## Corrections QA
## Terminé
