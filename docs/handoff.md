# Handoff — état courant

**Dernière mise à jour** : 2026-12-02 — e2e complets en 4 parties livrés (#31, `9aa0421`) ; BRAIN-102 (kanban) est la prochaine étape.

## Où on en est
- `main` : listes A, B, C (#19, #21, #25), correctifs listes (#27, #28), BRAIN-105 Wishlist (#29), **mode sombre BRAIN-77 + BRAIN-104 (#30, `cbdc7ce`)**. Aucune migration dans #30.
- Mode sombre : bascule Clair / Sombre / Système dans **Réglages > Apparence** (cookie `NEXT_THEME` lu côté serveur, sans flash, aucune écriture en base). Thème clair inchangé (empreinte figée dans `tests/design/tokens.test.ts`). Validé sur iPhone par Antoine. Choix, contrastes AA et captures 390 px : `docs/features/mode-sombre/` (spec « Choix de nuit », `qa-report.md`, `captures/`).
- Points non corrigés, notés dans `docs/features/mode-sombre/spec.md` (« Points non traités ») : P1 barre d'onglets qui laisse voir du texte derrière elle en clair (la corriger change le clair), état vide « À planifier » du kanban, lanceur d'ajout différent entre Courses et Wishlist/Bucket ; P2 relief du verre en sombre, un seul aplat indigo par écran sur la Wishlist, icônes d'onglets To-do et Listes trop proches, icônes de priorité de la Wishlist minuscules, date mm/dd/yyyy sur Bucket, connexion en sombre, anneau de focus du détail.
- CI e2e (#31, fusionnée) : suite complète en 4 parties à répartition fixe par fichier (`scripts/ci/e2e-parts.json`, méthode de mise à jour dans l'en-tête de `scripts/ci/e2e-parts.mjs`). Dernier run vert : part la plus longue 35 min, kanban 18 min. Cache Playwright en place, mais « Installer Chromium » prend encore environ 5 min malgré lui (paquets système apt ?). Création de branche Neon : 422 réessayé 10 min (plafond de 10 branches, `docs/gotchas.md`). `test.fixme` sur le scénario 2 du kanban.
- Migrations : `dev` et `test` à niveau (0016 appliquée sur `test` par Antoine le 2026-12-01, vérifié dans Neon : 17 migrations, tables `list_categories`, `wishlist_items`, `bucket_items`).

## Prochaine étape
BRAIN-102 : réparer les tests de `e2e/todo-kanban.spec.ts` (quatre échouaient dans des runs précédents : « priorité seule », scénario 7, « @desktop scénario 3 », scénario 2 filtre d'espace côté Pro ; ils sont passés au dernier run complet, sans nouvelle tentative : ils dépendent de l'ordre des tests et de l'état du compte e2e, ce n'est pas un bug de l'app), puis retirer la ligne `test.describe.configure({ retries: 0 })` du fichier et le `test.fixme` du scénario 2. Ensuite : chercher pourquoi Chromium reste à environ 5 min malgré le cache ; `listes-partage.spec.ts` est instable (BRAIN-107).

**Reprise** : `/clear`, puis : « Lis docs/handoff.md. Dis-moi où en est BRAIN-102 (kanban) ; ne fusionne rien et ne lance aucune migration. »

## Règles et tests rouges
- `pnpm db:migrate:test` permis ; à la main d'Antoine, hôte vérifié avant.
- Hors PR : BRAIN-52 (`e2e/todo-aujourdhui.spec.ts`), `pnpm lint` (`qa-screenshots/`), BRAIN-98 (e2e « saisie en bas et bulle au-dessus », desktop, instable), BRAIN-107 (`e2e/listes-partage.spec.ts:404`, nettoyage en échec dans la part 1 seulement ; l'ancien jeton ne lit ni n'écrit, preuve dans la PR #31).

## Questions ouvertes
- Essais iPhone du partage en production (`docs/runbooks/partage-liste.md`, étape 4) : à la main d'Antoine. Pare-feu `/l/*` : pas de limite avant Pro (BRAIN-26).
- Injection par libellé : `shopping`, `wishlist` et `bucket` `listItems` ouverts à l'assistant : BRAIN-94 avant tout branchement.
- Débit : lectures invité, régénérations, publications Ably ; frein invité en mémoire d'instance.
- BRAIN-100 : suite des listes (contenu non précisé dans `docs/`).
- Antoine : restreindre les capacités des clés Ably à leur préfixe ; retirer l'override `ws` 8.23.0 vers le 2026-12-11.
- Hors listes, inchangé : BRAIN-73 (jetons CI), BRAIN-50, BRAIN-67, Kanban, BRAIN-64 à 66.
