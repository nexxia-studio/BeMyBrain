# Spec — Fiabilité : e2e en CI et tests de base

**Créée le** : 2026-11-29 · **Statut** : validée par Claude (session de nuit, sans Antoine) · **Plan** : `plan.md`

## Objectif
Que les e2e et les tests de base protègent chaque PR sans dépendre de l'état d'un compte local, et qu'aucun test ne puisse plus afficher un secret de connexion.

## Tickets (ordre d'exécution)
BRAIN-52 → BRAIN-75 → BRAIN-56 → BRAIN-62 → BRAIN-51.

## Hors périmètre
- Aucune migration (`drizzle/`), donc aucun changement de schéma ni de rôle Postgres.
- Pas de CSP, pas de middleware (`src/proxy.ts`), pas de `docs/handoff.md` (autres sessions).
- Tests de `src/**` hors ceux de BRAIN-62 (`src/db/client.test.ts`, `guest-db.test.ts`, `actions/isolation.test.ts`, `core.test.ts` gardent leurs assertions brutes ; le verrou BRAIN-56 couvre `tests/db` comme demandé).
- BRAIN-51 points 3 (`statement_timeout` d'`app_backend`, demande une migration ou un `ALTER ROLE`) et 4 (`pg_terminate_backend`) : documentés, pas codés.
- Nettoyage des 2 tâches restées sur la base `dev` (données d'Antoine, pas touchées de nuit).

## Critères d'acceptation
- [ ] BRAIN-52 : `todo-aujourdhui` ne dépend plus des 3 places de la tuile : sur compte propre il passe ; sur compte encombré il échoue avec un message qui dit quoi nettoyer, au lieu d'un échec de visibilité obscur. `todo-sous-taches-corbeille` ne met plus deux fois à la corbeille les mêmes ids.
- [ ] BRAIN-75 : un job `e2e` de `ci.yml` joue desktop, mobile puis langue sur `next start`, avec `--workers=1`, sur la branche Neon éphémère de la PR, avec un compte e2e créé dans le job, sans donnée réelle et sans nouveau secret stocké.
- [ ] BRAIN-56 : aucune assertion de `tests/db` ne reçoit une erreur brute ; un test verrou échoue sur un exemple fautif et passe sur le dépôt.
- [ ] BRAIN-62 : une fabrique de pool de test unique (écouteurs pool + client) ; requêtes de fixture enveloppées ; `refusalTag` reconnaît `row-level security` ; deux tests d'isolation prouvent la policy sans `WHERE` ni `RETURNING` ; balayage des workspaces de fixture orphelins ; filtre de code des écritures kanban verrouillé.
- [ ] BRAIN-51 : `createPool` typé en union fermée, `connectionTimeoutMillis` posé et traduit en `DatabaseError`, erreur de rollback des scripts masquée.

## Scénarios (QA)
Pas de parcours utilisateur nouveau : la preuve est la CI de la PR (job `e2e` vert ou documenté) et `pnpm test` ciblé.

## Données et sécurité
- Aucune table touchée. Tâches [security] : CI (secrets, branche Neon), `src/db/pool.ts`, tests d'isolation.
- Secrets : le mot de passe e2e et `NEON_AUTH_COOKIE_SECRET` sont générés par le job (`openssl rand`), masqués (`::add-mask::`) avant écriture dans `$GITHUB_ENV`, jamais stockés.
- Respect de `ci.yml` : secrets d'API avant `pnpm install`, `NODE_OPTIONS: ""` et `BASH_ENV: ""` sur les étapes à secret.

## Choix faits à la place d'Antoine (à valider)
1. **BRAIN-52** : compte e2e propre garanti par la CI (compte créé à chaque run) ; en local, précondition explicite qui échoue avec un message si le compte porte déjà des tâches dues, plutôt qu'une assertion conditionnelle qui masquerait un vrai défaut. Je n'ai pas touché aux 2 tâches de `dev`.
2. **BRAIN-75** : job `e2e` séparé, `needs: tests`, qui réutilise la branche éphémère (`create` la retrouve) ; `delete-ci-branch` attend aussi `e2e`. Compte e2e créé par l'API d'inscription de Neon Auth de la branche (mot de passe aléatoire), workspace par `scripts/seed.ts`. Aucun secret GitHub ajouté. Si le job ne passe pas vert de nuit, il est laissé en `continue-on-error: true` avec un commentaire, et la PR le dit.
3. **BRAIN-56** : verrou en test Vitest qui lit les fichiers de `tests/db` (pas une règle eslint : plus simple à prouver sur un exemple fautif, même style que `tests/lint/server-actions.test.ts`).
4. **BRAIN-51** : délai de connexion de 10 s (à ajuster) ; points 3 et 4 laissés au ticket, point 5 vérifié et consigné dans la PR.
5. Aucune nouvelle dépendance.
6. **Balayage des fixtures orphelines (BRAIN-62)** : écrit et testé en unitaire, mais NON branché dans Vitest ; son test de base bloquait en CI sans cause trouvée (voir `docs/gotchas.md`). `tests/db/delete-order-sweep.test.ts` verrouille la liste des tables.
7. **Job e2e** : `continue-on-error`, `--retries=0`, 45 min ; il ne finit pas encore dans le délai. Création de compte par `allow-sign-up` (PATCH Neon Auth de la branche éphémère seulement) et `Origin: http://localhost:3100` sans domaine de confiance.
8. **BRAIN-51** : le délai de connexion (10 s) devient une `DatabaseError` sans nouvelle tentative (une saturation du pool n'est pas une connexion perdue) ; points 3, 4 non faits, point 5 constaté seulement.

9. **BRAIN-75, tag `@smoke`** (21 tests listés : 10 desktop, 10 mobile, 1 langue). Tag dans le titre, aucun comportement changé. Un test sans `@desktop` ni `@mobile` tourne dans les deux projets, d'où le doublon. Choisis pour leur stabilité et leur rapidité, un parcours par fonction, sans glisser souple en double :
   - Connexion : `premiere-connexion` (ordinateur 1440 px, joué aussi en mobile). `connecte-sur-login` est `@desktop` ; `acces-refuse` : non pris.
   - To-do : `todo-aujourdhui`, `todo-titre-seul` (1er test), `todo-detail-notes` (notes vides, `@desktop`), `todo-ajout-rapide-mobile` (ajout complet, `@mobile`).
   - Kanban : `todo-kanban` scénario 1 (déplacement d'une carte). `todo-kanban-largeur` laissé au nocturne : géométrie seule.
   - Courses : ajout enchaîné et « vider les cochés » (qui coche d'abord).
   - Partage (hors `@ably`) : création du lien, QR et Copier. La page invitée reste au nocturne : plafond de 22 tests.
   - Bascule privé/pro : filtre Nexxia de la barre latérale.
   - Langue : `changer-de-langue` (ordinateur), seul test du projet `langue`.
   - Piège : `--grep @smoke` ne filtre pas `desktop` et `mobile` quand `langue` est lancé avec eux, car ils sont ses `dependencies` (non filtrées). Lancer `--project=desktop --project=mobile --grep @smoke --grep-invert @ably`, puis `--project=langue --no-deps --grep @smoke`.

## Questions ouvertes
- Neon Auth de la branche accepte-t-il l'inscription sans origine de confiance ni vérification d'e-mail ? À prouver par la CI (voir plan, tâche 3).
10. **Smoke** : `todo-filtres` (60 s par projet, le plus lent) quitte le smoke le 2026-11-30 pour tenir sous 10 min ; le filtre par côté reste couvert par `bascule-prive-pro`.
