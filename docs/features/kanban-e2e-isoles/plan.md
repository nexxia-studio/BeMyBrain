# Plan — e2e du kanban isolés (BRAIN-102)

**Spec** : `spec.md` · **Branche** : `fix/brain-102-kanban-e2e-isoles` · **Créé le** : 2026-12-02

## Tâches
- [x] **1. Diagnostic** : tableau des suppositions par test, mesures locales et CI, chronométrage du scénario 2 (`spec.md`).
- [x] **2. Marque par test, ménage en fixture `tidy`, filtre remis à zéro** (`e2e/todo-kanban-shared.ts`, `e2e/todo.ts`, les deux fichiers de spec). Vérifié : 47 tests verts en local (desktop + mobile, kanban + glisser + largeur).
- [x] **3. Scénario 2 scindé et réactivé** ; `retries: 0` retiré ; `budget()` sur 5 tests longs.
- [x] **4. `CLAUDE.md` : règle « Refs BRAIN-xx »** (section Git).
- [ ] **5. PR « test(e2e): kanban, chaque test crée et nettoie ses données (BRAIN-102) »**, étiquette `e2e-complet`, 2 suites complètes vertes de suite (une à la fois). Durées de `e2e-parts.json` mises à jour d'après le run 46900992002 (spec, choix 8) ; 2 suites à rejouer sur le commit final.

## Corrections QA
## Corrections audit/relecture
