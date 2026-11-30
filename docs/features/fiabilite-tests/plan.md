# Plan — Fiabilité : e2e en CI et tests de base

**Spec** : `spec.md` · **Branche** : `feat/fiabilite-tests` · **Créé le** : 2026-11-29

## Tâches
- [ ] **1. Rendre `todo-aujourdhui` indépendant du compte (BRAIN-52)**
  - Fichiers : `e2e/todo-aujourdhui.spec.ts`, `e2e/todo-sous-taches-corbeille.spec.ts`, éventuellement `e2e/todo.ts`
  - Test : le spec lui-même (précondition explicite sur les compteurs avant parcours) ; vérifier que `trashTasks` tolère un id déjà à la corbeille, sinon retirer le double appel du test l.153-167.
  - Fini quand : le spec se lit sans l'hypothèse « au plus une tâche en retard », message d'échec clair, aucun double nettoyage. Jeu e2e seulement si un compte propre est disponible, sinon le dire.
- [ ] **2. Script de compte e2e pour la CI (BRAIN-75) [security]**
  - Fichiers : `scripts/ci/e2e-account.mjs` (+ `.test.ts`), sans dépendance : inscription via Neon Auth de la branche, lecture de l'id utilisateur, export de `SEED_OWNER_USER_ID`. Le workspace est créé par `scripts/seed.ts`, lancé à l'étape suivante.
  - Test : `scripts/ci/e2e-account.test.ts` — requêtes construites, aucun secret dans les sorties, masquage avant écriture dans `$GITHUB_ENV`.
  - Fini quand : tests verts.
- [ ] **3. Job `e2e` dans `ci.yml` (BRAIN-75) [security]**
  - Fichiers : `.github/workflows/ci.yml`, `scripts/ci/workflows.test.ts`
  - Test : `workflows.test.ts` — ordre secrets avant install, `NODE_OPTIONS`/`BASH_ENV` vides, pas de `vars.*` hors noms admis, `delete-ci-branch` attend `e2e`.
  - Fini quand : job poussé, observé en CI ; vert, ou `continue-on-error` documenté après trois essais.
- [ ] **4. Verrou « aucune erreur brute » + passage des assertions de `tests/db` (BRAIN-56) [security]**
  - Fichiers : `tests/lint/db-raw-errors.test.ts`, `tests/db/schema-tasks.test.ts`, `isolation-core.test.ts`, `isolation-tasks.test.ts`, `context-color.test.ts`, `tests/factories/*`
  - Test d'abord : le verrou échoue sur un exemple fautif (chaîne en test), puis sur les 4 fichiers, puis passe.
  - Fini quand : verrou vert, aucune assertion brute dans `tests/db`.
- [ ] **5. Fabrique de pool de test et fixtures enveloppées (BRAIN-62) [security]**
  - Fichiers : `tests/factories/pool.ts`, `core.ts`, `as-user.ts`, pools de `tests/db/*.test.ts` listés dans le ticket
  - Fini quand : tous les pools de test (hors `pool-connection-loss`, volontairement bruts) posent les deux écouteurs ; erreurs de fixture étiquetées.
- [ ] **6. `refusalTag` et tests d'isolation sans `WHERE`/`RETURNING` (BRAIN-62) [security]**
  - Fichiers : `tests/factories/refusal.ts` (+ test), `tests/db/isolation-tasks.test.ts`, `isolation-task-relations.test.ts`
  - Fini quand : un « must be owner » n'est plus étiqueté RLS ; nombre de lignes affecté assertionné.
- [ ] **7. Balayage des workspaces de fixture orphelins (BRAIN-62) [security]**
  - Fichiers : `tests/factories/sweep-fixtures.ts`, écrit et testé en unitaire ; NON branché (voir spec : le test de base du balayage bloquait en CI sans cause trouvée)
  - Fini quand : les workspaces `test-A-*`/`test-B-*` anciens sont supprimés avant la suite, sans toucher à ceux d'un run en cours.
- [ ] **8. Verrouiller le filtre de code des écritures kanban (BRAIN-62) [security]**
  - Fichiers : `src/modules/actions/isolation.test.ts`
  - Fini quand : utilisateur membre des deux workspaces, session B avec ids de A, refus attesté.
- [ ] **9. Durcir `createPool` (BRAIN-51) [security]**
  - Fichiers : `src/db/pool.ts`, `src/db/admin.ts`, tests associés
  - Fini quand : `role` en union fermée, `connectionTimeoutMillis` traduit en `DatabaseError`, rollback de `withAdminTx` masqué.
- [ ] **10. Docs et PR brouillon**
  - Fichiers : `docs/gotchas.md` si piège nouveau ; PR brouillon « Fiabilité : e2e en CI et tests de base ». Pas `handoff.md`.

## Corrections QA

## Terminé
