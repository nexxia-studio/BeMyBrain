# Spec — E2E complets en 4 parties (BRAIN-103) + diagnostic du kanban (BRAIN-102)

**Créée le** : 2026-11-30 (session de nuit, Sonnet) · **Statut** : validée (consigne d'Antoine) · **Plan** : `plan.md`

## Objectif
Faire passer la suite e2e complète sous 25 min en la découpant en 4 parties parallèles, chacune sur sa propre branche Neon éphémère et son propre compte e2e, et établir pour chacun des 11 échecs de `e2e/todo-kanban.spec.ts` si la cause est le test ou l'app.

## Hors périmètre
- Corriger l'app (BRAIN-102) : si la cause est l'app, on écrit le diagnostic, on ne corrige pas.
- Changer le smoke bloquant de `ci.yml`.

## Critères d'acceptation
- [ ] `e2e-complet.yml` lance 4 jobs (matrice Playwright `--shard=i/4`), chacun avec sa branche Neon `ci/e2e-<run>-<i>` et son compte e2e (courriel distinct).
- [ ] Un job de fin fusionne les rapports (blob reporter + `merge-reports`) et publie le résumé de durées ; le champ « fichiers » du déclenchement manuel reste valable (pas de sharding si renseigné, ou sharding sur la liste).
- [ ] Les 4 branches Neon sont supprimées en fin de run, même en échec.
- [ ] Aucun secret dans les journaux (`::add-mask::`, pas de `vars.*` pour une valeur sensible), verrous de `scripts/ci/workflows.test.ts` respectés.
- [ ] Durée de la suite complète < 25 min, mesurée sur la PR.
- [ ] BRAIN-102 : chaque échec kanban classé test/app avec preuve ; `qa-report.md` du dossier concerné mis à jour.

## Données et sécurité
- [security] : workflow de CI, secrets Neon. Reviewer puis security-auditor.
- Pas de migration, pas de table.

## Choix de nuit
(alimenté pendant le travail)
