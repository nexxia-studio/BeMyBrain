# Handoff — état courant

**Dernière mise à jour** : 2026-11-29 — PR B listes (partage, temps réel) fusionnée (#21, `2d6b0a3`) ; BRAIN-83 en exécution.

## En cours : BRAIN-83 Défilement (2026-11-29)
- Spec et plan sur `feat/brain-83-defilement` (`docs/features/brain-83-defilement/`), en attente de relecture d'Antoine (3 questions ouvertes dans la spec).
- Après validation : `/clear`, `/model sonnet`, puis `Exécute docs/features/brain-83-defilement/plan.md avec subagent-driven-development, en dispatchant subagent_type implementer pour chaque tâche et subagent_type reviewer par bloc de tâches (une par une pour les tâches [security] et les migrations), puis security-auditor après le reviewer de chaque tâche [security]. Tests ciblés pendant les tâches, suite complète une seule fois avant la PR.`

## Où on en est
- `main` : PR A Courses livrée (#19, `9e9da98`), migration 0011 en production.
- PR B : tâches 19 à 32 et 34 codées ; 33 codée (`f1868f7`), essai QR sur iPhone à faire ; 35 ouverte (pare-feu, e2e du partage, QA) ; 18 partielle (`ABLY_API_KEY` et `SHARE_TOKEN_KEY` posées, `DATABASE_GUEST_URL` non posée).
- Migrations : `test` à niveau (16 migrations, 0012 à 0015 appliquées le 2026-11-29 après la fusion de #21, hôte vérifié). `dev` à niveau depuis le 2026-11-29 (`DATABASE_GUEST_URL` de dev posée par `pnpm dev:guest-password`). Production : migrée par la CI à la fusion de #21.

## Prochaine étape
Le geste post-fusion ci-dessous (PR B déjà fusionnée, #21) ; ensuite PR C (tâches 36 à 49). Détail et essais iPhone : `docs/runbooks/partage-liste.md`.

## Geste post-fusion (aucune valeur écrite ici)
1. PR B fusionnée (#21) ; vérifier « Migration production (job) » vert et le déploiement de production.
2. Actions → « Poser le mot de passe app_guest » → Run workflow sur `main` : pose le mot de passe, `DATABASE_GUEST_URL` (Production, Sensitive) et redéploie. Aucun geste dans Neon ni Vercel (détail : `docs/runbooks/partage-liste.md`).
3. Pare-feu `/l/*` : rien à poser (Hobby, une seule règle de limite de débit, déjà prise par `limite-connexion`). Deux règles (GET 60/min, POST 10/min) au passage en Pro, BRAIN-26 (détail : même runbook).
4. Essais de la page invitée en production, après 1 à 3 seulement (pas sur la preview, protégée par la connexion Vercel) ; repli : révoquer le lien (`docs/features/listes/qa-report.md`).

## Règles et tests rouges
- Jamais `pnpm db:migrate:test` avant la fusion de la PR qui porte la migration.
- Rouges attendus en local : `guest-read` et `guest-write` seulement (`DATABASE_TEST_GUEST_URL` absente : mot de passe `app_guest` non posé sur `test`). Les autres fichiers de base passent depuis la mise à niveau de `test` (156 tests). Hors PR : BRAIN-52 (`e2e/todo-aujourdhui.spec.ts`), `pnpm lint` (`qa-screenshots/`).

## Questions ouvertes
- Débit : lectures invité (aucun pare-feu avant BRAIN-26 ; plafonds en base seulement), régénérations, publications Ably ; frein invité en mémoire d'instance.
- `shopping.listItems` ouvert à l'assistant (injection par libellés) : à traiter avant tout branchement de l'assistant.
- Antoine : restreindre les capacités des clés Ably à leur préfixe ; retirer l'override `ws` 8.23.0 vers le 2026-12-11.
- Hors listes, inchangé : BRAIN-73 (jetons CI), BRAIN-50, BRAIN-67, Kanban, BRAIN-64 à 66.

**Reprise** : `/clear`, `/model sonnet`, puis : `Exécute docs/features/listes/plan.md à partir de la tâche 36 (PR C, branche feat/listes-envies, partie de main après fusion de B), avec subagent-driven-development : implementer par tâche, reviewer par bloc (une par une pour [security] et migrations), security-auditor après le reviewer des [security]. Tests ciblés pendant, suite complète avant la PR.`
