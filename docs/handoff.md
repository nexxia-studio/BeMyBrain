# Handoff — état courant

**Dernière mise à jour** : 2026-11-30 — PR C Wishlist et Bucket List fusionnée (#25, `8d8db60`) ; branche `fix/listes-e2e`, PR #27 ouverte.

## Où on en est
- `main` : PR A Courses (#19, `9e9da98`) ; PR B partage et temps réel (#21, `2d6b0a3`, tâches 18 et 35 ouvertes) ; PR C envies (#25, `8d8db60`, migration 0016).
- CI de `main` rouge après #25 (`DELETE_ORDER` sans les tables de 0016), corrigée par #28 (`6e06d89`) ; CI verte (run 46450818558).
- PR #27 (ouverte) : retour de connexion vers la Wishlist par rechargement complet (`location.replace`), e2e des Courses et des envies stabilisés. Audit sécurité SÛR.
- `/qa listes` : 12 scénarios PASS sur `next start` (`docs/features/listes/qa-report.md`). Non joués : iPhone réel, mode avion, QR scanné.
- `/impeccable critique` passée ; suivis dans `plan.md` (Tickets), dont « Moye… » tronqué à 390 px.
- Tâches 36 à 49 cochées. Suite complète `pnpm test` : vérifiée par la CI de #27, pas jouée en local.
- Migrations : `dev` à niveau (0016 appliquée le 2026-11-30) ; `test` à 0015, 0016 absente.

## Prochaine étape
Fusionner PR #27 après CI verte, à la main d'Antoine (la session ne fusionne pas).

**Reprise** : `/clear`, puis : « Lis docs/handoff.md. Vérifie la CI de la PR #27 (fix/listes-e2e). Si elle est verte, dis-le à Antoine, qui fusionne. Ne fusionne rien et ne lance aucune migration. »

## Règles et tests rouges
- `pnpm db:migrate:test` permis (#25 fusionnée) ; à la main d'Antoine, hôte vérifié avant. Tant qu'il n'est pas joué, les tests de base de 0016 sont rouges en local.
- Hors PR : BRAIN-52 (`e2e/todo-aujourdhui.spec.ts`), `pnpm lint` (`qa-screenshots/`), BRAIN-98 (e2e « saisie en bas et bulle au-dessus », desktop, instable).

## Questions ouvertes
- Essais iPhone du partage en production (`docs/runbooks/partage-liste.md`, étape 4) : à la main d'Antoine. Pare-feu `/l/*` : pas de limite avant Pro (BRAIN-26).
- Injection par libellé : `shopping`, `wishlist` et `bucket` `listItems` ouverts à l'assistant : BRAIN-94 avant tout branchement.
- Débit : lectures invité, régénérations, publications Ably ; frein invité en mémoire d'instance.
- BRAIN-100 : suite des listes (contenu non précisé dans `docs/`).
- Antoine : restreindre les capacités des clés Ably à leur préfixe ; retirer l'override `ws` 8.23.0 vers le 2026-12-11.
- Hors listes, inchangé : BRAIN-73 (jetons CI), BRAIN-50, BRAIN-67, Kanban, BRAIN-64 à 66.
