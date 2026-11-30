# Handoff — état courant

**Dernière mise à jour** : 2026-11-30 — BRAIN-83 Défilement fusionnée (#23, `d1015b4`), QA PASS.

## Où on en est
- `main` : PR A Courses (#19, `9e9da98`) ; PR B listes partage et temps réel (#21, `2d6b0a3`, 2026-11-29) ; BRAIN-83 Défilement (#23, `d1015b4`, 2026-11-30, aucune migration).
- BRAIN-83 : essai iPhone d'Antoine validé, retouches (animation Liquid Glass, rebond iOS) dans la même PR. QA scénarios 1 à 5 et ordinateur : PASS (`docs/features/brain-83-defilement/qa-report.md`).
- BRAIN-83, non joués en QA : page courte sans clignotement, veto après suppression de tâche, liste vidée en plein glisser, palette seule.
- BRAIN-83, limites connues : lancer très court sur iPhone ; clignotement unique sur page qui défile de moins de ~90 px ; page de moins de deux écrans : bas = « haut ».
- Migrations : `test` à niveau (16), `DATABASE_TEST_GUEST_URL` posée par `pnpm dev:guest-password --target test` (`4034c5d`). `dev` à niveau. Production migrée par la CI à la fusion de #21.
- Mot de passe `app_guest` en production : run « Poser le mot de passe app_guest » vert sur `main` le 2026-11-29 à 19:48Z (après #21 à 19:41Z). Essais iPhone de la page invitée en production : pas encore joués, aucun compte rendu dans `docs/`.

## Prochaine étape
PR C : tâches 36 à 49 de `docs/features/listes/plan.md`, branche `feat/listes-envies` depuis `main`. Essais iPhone du partage en production : `docs/runbooks/partage-liste.md`, étape 4 (à la main d'Antoine).

**Reprise** : `/clear`, `/model sonnet`, puis : `Exécute docs/features/listes/plan.md à partir de la tâche 36 (PR C, branche feat/listes-envies, partie de main), avec subagent-driven-development : implementer par tâche, reviewer par bloc (une par une pour [security] et migrations), security-auditor après le reviewer des [security]. Tests ciblés pendant, suite complète avant la PR.`

## Règles et tests rouges
- Jamais `pnpm db:migrate:test` avant la fusion de la PR qui porte la migration.
- Rouges attendus en local : aucun fichier de base (`test` à niveau).
- Hors PR : BRAIN-52 (`e2e/todo-aujourdhui.spec.ts`), `pnpm lint` (`qa-screenshots/`), BRAIN-98 (e2e « saisie en bas et bulle au-dessus », desktop, instable : 3/3 verts rejoués).

## Questions ouvertes
- Débit : lectures invité (aucun pare-feu avant BRAIN-26 ; plafonds en base seulement), régénérations, publications Ably ; frein invité en mémoire d'instance.
- `shopping.listItems` ouvert à l'assistant (injection par libellés) : à traiter avant tout branchement de l'assistant.
- Antoine : restreindre les capacités des clés Ably à leur préfixe ; retirer l'override `ws` 8.23.0 vers le 2026-12-11.
- Hors listes, inchangé : BRAIN-73 (jetons CI), BRAIN-50, BRAIN-67, Kanban, BRAIN-64 à 66.
