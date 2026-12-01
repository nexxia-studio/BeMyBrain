# Handoff — état courant

**Dernière mise à jour** : 2026-12-01 — mode sombre livré (#30, `cbdc7ce`) ; PR #31 (e2e en parties) ouverte, non fusionnée.

## Où on en est
- `main` : listes A, B, C (#19, #21, #25), correctifs listes (#27, #28), BRAIN-105 Wishlist (#29), **mode sombre BRAIN-77 + BRAIN-104 (#30, `cbdc7ce`)**. Aucune migration dans #30.
- Mode sombre : bascule Clair / Sombre / Système dans **Réglages > Apparence** (cookie `NEXT_THEME` lu côté serveur, sans flash, aucune écriture en base). Thème clair inchangé (empreinte figée dans `tests/design/tokens.test.ts`). Validé sur iPhone par Antoine. Choix, contrastes AA et captures 390 px : `docs/features/mode-sombre/` (spec « Choix de nuit », `qa-report.md`, `captures/`).
- Points non corrigés, notés dans `docs/features/mode-sombre/spec.md` (« Points non traités ») : P1 barre d'onglets qui laisse voir du texte derrière elle en clair (la corriger change le clair), état vide « À planifier » du kanban, lanceur d'ajout différent entre Courses et Wishlist/Bucket ; P2 relief du verre en sombre, un seul aplat indigo par écran sur la Wishlist, icônes d'onglets To-do et Listes trop proches, icônes de priorité de la Wishlist minuscules, date mm/dd/yyyy sur Bucket, connexion en sombre, anneau de focus du détail.
- PR #31 (`ci/e2e-paralleles`, ouverte, ne pas fusionner sans suite complète verte) : e2e complets en parties, diagnostic du kanban (BRAIN-102, 10 échecs sur 11 causés par le test). Run à 2 parts : rouge, 55 min par part (d'où le retour à 4 parts) ; branches Neon limitées à 10 (`docs/gotchas.md`). Diagnostic de durée et BRAIN-107 dans la description de la PR.
- Migrations : `dev` à niveau ; `test` à 0015, 0016 absente (`pnpm db:migrate:test` permis, à la main d'Antoine).

## Prochaine étape
PR #31 : décision d'Antoine du 2026-12-01 appliquée — la suite complète repasse à 4 parts (cible 25 min, quota Neon juste), les jumeaux DESKTOP des tests de givre d'`effets-de-verre` sont supprimés (variantes mobiles gardées, cible iPhone) et les 3 e2e « démo fermée » aussi (couverts par `tests/build/no-demo.test.ts`). Reste : lire le résultat de la suite complète (durée, verdict) dans la description de la PR, qu'Antoine fusionne s'il est vert ; le scénario 2 du kanban reste fragile (BRAIN-102).

**Reprise** : `/clear`, puis : « Lis docs/handoff.md. Regarde la description de la PR #31 et dis-moi où on en est ; ne fusionne rien et ne lance aucune migration. »

## Règles et tests rouges
- `pnpm db:migrate:test` permis ; à la main d'Antoine, hôte vérifié avant. Tant qu'il n'est pas joué, les tests de base de 0016 sont rouges en local.
- Hors PR : BRAIN-52 (`e2e/todo-aujourdhui.spec.ts`), `pnpm lint` (`qa-screenshots/`), BRAIN-98 (e2e « saisie en bas et bulle au-dessus », desktop, instable), BRAIN-107 (`e2e/listes-partage.spec.ts:404`, nettoyage en échec dans la part 1 seulement ; l'ancien jeton ne lit ni n'écrit, preuve dans la PR #31).

## Questions ouvertes
- Essais iPhone du partage en production (`docs/runbooks/partage-liste.md`, étape 4) : à la main d'Antoine. Pare-feu `/l/*` : pas de limite avant Pro (BRAIN-26).
- Injection par libellé : `shopping`, `wishlist` et `bucket` `listItems` ouverts à l'assistant : BRAIN-94 avant tout branchement.
- Débit : lectures invité, régénérations, publications Ably ; frein invité en mémoire d'instance.
- BRAIN-100 : suite des listes (contenu non précisé dans `docs/`).
- Antoine : restreindre les capacités des clés Ably à leur préfixe ; retirer l'override `ws` 8.23.0 vers le 2026-12-11.
- Hors listes, inchangé : BRAIN-73 (jetons CI), BRAIN-50, BRAIN-67, Kanban, BRAIN-64 à 66.
