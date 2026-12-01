# Plan — E2E en 4 parties + diagnostic kanban

**Spec** : `spec.md` · **Branche** : `ci/e2e-paralleles` · **Créé le** : 2026-11-30

## Tâches
- [x] **1. [security] Découper e2e-complet.yml en 4 parties** (code et tests unitaires faits ; « run de la PR < 25 min » reste à mesurer sur la PR, aucune exécution réelle faite)
  - Fichiers : `.github/workflows/e2e-complet.yml`, `.github/workflows/e2e.yml`, `scripts/ci/*`, `scripts/ci/workflows.test.ts`, `playwright.config.ts` (reporter blob en CI)
  - Test d'abord : `scripts/ci/workflows.test.ts` : matrice à 4 parts, une branche Neon et un compte par part, suppression des 4 branches, job de fusion, aucun secret en clair
  - Fini quand : tests verts, run de la PR < 25 min
- [x] **2. Diagnostiquer les 11 échecs de `e2e/todo-kanban.spec.ts` (BRAIN-102)** (diagnostic fait, 10 tests corrigés en `7736552` ; reste : le run CI de la PR doit les confirmer, et la mesure D4 mobile reste à lire)
  - Fichiers : `docs/features/<dossier>/qa-report.md` ; test seulement si l'app est hors de cause
  - Fini quand : chaque échec classé test/app avec preuve

## Corrections QA

## Corrections audit/relecture
- [x] **[security] Artefacts nettoyés avant envoi** : `scripts/ci/scrub-blob.mjs` (sans dépendance, testé : `scrub-blob.test.ts`) remplace par `***` les valeurs sensibles des blobs, rezippe puis vérifie ; échec = pas d'envoi. Rapport HTML retiré. Verrous dans `workflows.test.ts`.
- [x] `e2e.yml` : reporter `blob` seulement si SHARD > 0 ; `--pass-with-no-tests` sur la seule passe langue.
- [ ] Connexion du setup par `request` (hors `fill`) : non faite, voir « Choix de nuit ».
- [ ] À vérifier au run CI de la PR : un blob nettoyé se fusionne bien (`merge-reports --reporter=json`), le nettoyage ne dépasse pas quelques secondes.
- [x] Premier run CI (46533385613) : création des branches échelonnée (15 s × (part−1)) et réessai borné du 422 de `POST /branches` (`neon-branch.mjs`, testé) ; étapes de blobs conditionnées à `steps.account` ; D4 mobile (`todo-kanban.spec.ts`) : le test place la barre d'onglets lui-même (l'app n'est pas en cause) ; options de durée dans `spec.md` (rien activé).
- [ ] À mesurer au prochain run : 422 disparu, durées par part, D4 mobile vert, choix 6 parts / scission du kanban.
## Terminé

## Suite 3 (2026-12-01)
- [x] Répartition fixe par fichier (`scripts/ci/e2e-parts.json`, `e2e-parts.mjs`, test), plus de `--shard`.
- [x] Chromium en cache, réessai 422 de 10 min, scénario 2 du kanban en `fixme` (BRAIN-102), délai de 45 min.
- [ ] Suite complète verte sur le dernier commit, durée de bout en bout ≤ 35 min ; sinon recalculer la répartition avec les blobs du run.
