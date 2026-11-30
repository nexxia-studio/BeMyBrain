# Documentation — BeMyBrain

Index lu par Claude au démarrage (via `@docs/README.md` dans CLAUDE.md). Une ligne par fichier. Mis à jour par l'agent `scribe`.

| Fichier | Contenu | Quand le lire |
| --- | --- | --- |
| `handoff.md` | État courant, dernière action, prochaine étape | Début de chaque session |
| `gotchas.md` | Pièges connus : symptôme → cause → parade | Avant de coder, avant de déboguer |
| `architecture.md` | Modules, tables, flux principaux, intégrations | Avant une spec, avant un changement de schéma |
| `roadmap.md` | Phases, décisions par module, état des intégrations | Avant de spécifier un nouveau module |
| `decisions/` | ADR : une décision structurante par fichier | Avant de proposer un choix déjà tranché |
| `decisions/ADR-006-animation-motion-et-gsap.md` | Motion pour l'interface, GSAP pour les moments signature | Avant toute animation |
| `decisions/ADR-007-multilingue-fr-en.md` | Interface FR/EN avec next-intl, aucun texte en dur | Avant tout texte d'interface |
| `decisions/ADR-008-pwa-mobile-d-abord.md` | Web app installable, mobile d'abord, logique hors des composants | Avant tout écran |
| `decisions/ADR-009-registre-d-actions.md` | Actions déclarées une fois, appelables par la palette, l'assistant, WhatsApp et Slack | Avant toute action utilisateur |
| `decisions/ADR-010-migrations-production-par-ci.md` | Migrations de production par GitHub Actions ; aucun accès propriétaire de prod en local ni sur Vercel | Avant toute migration ou config d'environnement |
| `decisions/ADR-011-temps-reel-listes.md` | Synchro instantanée des listes : Ably en simple signal, la donnée passe par nos chemins sécurisés ; Neon Realtime et SSE écartés | Avant tout temps réel |
| `runbooks/restauration-production.md` | Restaurer la production Neon, fenêtre de 6 h, test du 2026-11-18 | En cas de perte de données en production |
| `runbooks/sentry.md` | Sentry : projet, activation, données personnelles, alerte e-mail, limite du chargement différé | Avant de toucher à Sentry, en cas d'erreur en production |
| `runbooks/partage-liste.md` | Lien invité des Courses : geste de `app_guest` après fusion, en dev (`pnpm dev:guest-password`, `--target test`) et en production, pare-feu `/l/*`, essais iPhone | Après la fusion de la PR B, avant de toucher au partage |
| `runbooks/veille-base.md` | Écran d'erreur après une veille de la base (BRAIN-50) : cause, nouvelle tentative, script de reproduction, vérification sur preview | En cas de `DatabaseError` à l'ouverture, avant de toucher au pool |
| `features/<nom>/` | `spec.md`, `plan.md`, `qa-report.md` d'une feature | Pendant la feature |
| `features/_template/` | Modèles de spec et de plan | Au `/feature` |
| `design/references/` | Visuels de référence (liquid glass, bento) | Avant DESIGN.md et toute UI |
| `instructions-projet-claude-ai.md` | Texte à coller dans le Projet claude.ai, pas lu par Claude Code | Une fois, à la mise en place |

## Conventions
- Français, phrases courtes, un fait par ligne. Daté quand ça compte.
- Rien de secret ici : pas de clé, pas d'URL d'admin, pas de donnée personnelle de clients finaux (le brief décrit l'entreprise cliente, jamais ses clients).
- Un fichier qui n'est plus vrai est corrigé ou supprimé, pas laissé « pour l'historique » (git s'en charge).
