# Handoff — état courant

**Dernière mise à jour** : 2026-11-29 — PR B listes (partage, temps réel) codée sur `feat/listes-partage` (`313c0d4`), PR en brouillon, non fusionnée.

## Où on en est
- `main` : PR A Courses livrée (#19, `9e9da98`), migration 0011 en production.
- PR B : tâches 19 à 32 et 34 codées ; 33 codée (`f1868f7`), essai QR sur iPhone à faire ; 35 ouverte (pare-feu, e2e du partage, QA) ; 18 partielle (`ABLY_API_KEY` et `SHARE_TOKEN_KEY` posées, `DATABASE_GUEST_URL` non posée).
- Migrations 0012 à 0014 : ni sur `test` ni en production ; sur `dev` depuis le 2026-11-29 (exception d'Antoine, comme 0011). Preuve des tests de base : CI éphémère de la PR, jamais vue verte.

## Prochaine étape
Fusionner la PR B après CI verte et relecture d'Antoine, puis le geste ci-dessous ; ensuite PR C (tâches 36 à 49). Détail et essais iPhone : `docs/runbooks/partage-liste.md`.

## Geste post-fusion (aucune valeur écrite ici)
1. Fusionner la PR B ; attendre « Migration production (job) » vert (crée `app_guest` sans mot de passe).
2. Neon → branche `production` → Roles → `app_guest` → Reset password, À TESTER SUR `dev` D'ABORD (rôle « no_login » : l'API Neon a refusé le reset en CI, 422 ; si la console refuse aussi, il faut un geste par la CI). Pas l'éditeur SQL : il garde l'historique. Copier vers 1Password. Dev : même geste sur `dev`, URL dans `.env` sous `DATABASE_GUEST_URL`, sans l'afficher.
3. URL = celle d'`app_backend` avec le rôle `app_guest`, même hôte et base, mot de passe encodé ; Vercel → `DATABASE_GUEST_URL`, Production seulement, Sensitive ; jamais `vercel env pull`.
4. Redéployer après la pose (« Re-run failed jobs » ne suffit pas). Sans la variable : seule la page invitée renvoie sa page d'erreur neutre.
5. Pare-feu Vercel, Path commence par `/l/` : GET 60/min et POST 10/min par IP, deux règles (détail et test : `docs/runbooks/partage-liste.md`).

## Règles et tests rouges
- Jamais `pnpm db:migrate:test` avant la fusion de la PR qui porte la migration.
- Rouges attendus en local (base de test requise) : `share.test`, `shopping/isolation.test`, `isolation-share-links`, `mutations*.test`, `actions/isolation.test`, `guest-read`, `guest-write`. Hors PR : BRAIN-52 (`e2e/todo-aujourdhui.spec.ts`), `pnpm lint` (`qa-screenshots/`).

## Questions ouvertes
- Débit : lectures invité (pare-feu seulement), régénérations, publications Ably ; frein invité en mémoire d'instance.
- `shopping.listItems` ouvert à l'assistant (injection par libellés) : à traiter avant tout branchement de l'assistant.
- Antoine : restreindre les capacités des clés Ably à leur préfixe ; retirer l'override `ws` 8.23.0 vers le 2026-12-11.
- Hors listes, inchangé : BRAIN-73 (jetons CI), BRAIN-50, BRAIN-67, Kanban, BRAIN-64 à 66.

**Reprise** : `/clear`, `/model sonnet`, puis : `Exécute docs/features/listes/plan.md à partir de la tâche 36 (PR C, branche feat/listes-envies, partie de main après fusion de B), avec subagent-driven-development : implementer par tâche, reviewer par bloc (une par une pour [security] et migrations), security-auditor après le reviewer des [security]. Tests ciblés pendant, suite complète avant la PR.`
