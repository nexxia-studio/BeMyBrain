# Spec — Ménage des e2e en un seul lot (BRAIN-125)

**Créée le** : 2026-12-21 · **Statut** : livrée, PR #46 non fusionnée (décision CTO donnée au lancement, session de nuit) · **Plan** : `plan.md`

## Objectif
Le ménage de fin de test des e2e de la to-do ne dépend plus du nombre de tâches créées : il met tout à la corbeille en base, en un lot, au lieu d'ouvrir chaque tâche dans l'interface.

Cause établie (non rediagnostiquée) : une navigation et un clic par tâche, jusqu'à 24 tâches, environ 8,5 s chacune en CI. D'où « Fixture tidy timeout of 120000ms exceeded during teardown » sur `todo-kanban-glisser.spec.ts` (run 50846431233, part 4).

## Hors périmètre
- Tout code produit : pas d'action de registre, pas de route, pas de migration, rien de visible pour l'utilisateur.
- Le ménage des listes (Courses, Wishlist, Bucket).
- La lenteur de création des tâches dans le corps des tests.
- Les fichiers de specs qui appellent `trashTasks`.

## Faisabilité (vérifiée le 2026-12-21, sonde jouée en local sur `dev`)
- **Connexion** : `DATABASE_AUTHENTICATED_URL`, déjà présente dans le processus Playwright : `.env` en local, `$GITHUB_ENV` en CI (branche éphémère du job). Rien à changer dans le workflow.
- **Rôle** : `app_backend`, comme l'app. Vu en base : `rolbypassrls = false`.
- **Identité** : `GET <Neon Auth>/token` avec les cookies de session du navigateur de test, comme l'app (`getSessionToken`). Le JWT est vérifié par le vrai `createTokenVerifier` (signature, iss, aud, exp) et passe par le vrai `createWithUserDb`. Aucune identité posée à la main.
- **Compte** : le JWT porte `email`, comparé à `E2E_USER_EMAIL`.
- **Workspace** : `getWorkspaceForUser`, le même choix que l'app.
- Aucun nouveau secret, aucun affaiblissement de la RLS.

## Critères d'acceptation
- [x] `trashTasks(page, ids)` met toutes les tâches à la corbeille sur une seule connexion, par `moveTaskToTrash`.
- [x] Une tâche inconnue ou déjà à la corbeille est ignorée (sous-tâche partie avec sa parente comprise).
- [x] Un échec sur une tâche n'empêche pas les suivantes ; l'erreur finale liste celles qui restent.
- [x] Si la connexion ou la transaction entière échoue, l'erreur liste toutes les tâches demandées.
- [x] `sweepTasks` trouve, des deux côtés, les tâches actives dont le titre commence par le préfixe et contient la marque : terminées, annulées et sous-tâches sans échéance comprises. Préfixe et marque sont du texte, jamais un motif.
- [x] Le ménage ne voit ni ne touche une tâche d'un autre workspace.
- [x] Refus avant toute connexion : hôte `ep-autumn-cloud`, hôte de `NEON_PRODUCTION_HOST`, rôle autre que `app_backend`.
- [x] Refus si la session du navigateur n'est pas celle du compte e2e.
- [x] Aucune erreur ne porte d'URL, d'hôte, de jeton ou d'erreur brute du pilote.
- [x] Le délai de `tidy` est de 60 s : 12,4 s mesurés en CI sur un seul run, marge gardée pour les vagues lentes de Neon.

## Scénarios (joués pour le qa-report)
1. `todo-kanban-glisser.spec.ts` :640, :690, :728 avec 3 à 6 s de retard sur chaque Server Action : verts, durée du ménage avant et après.
2. Requête de contrôle après le ménage : aucune tâche du test encore active.
3. Suite complète en CI, une fois, comparée à `main`.

## Données et sécurité
- Table écrite : `tasks` (`deleted_at`), par la fonction métier existante. RLS active, filtre `workspace_id` en plus.
- Argent : non. Tâche marquée `[security]` : elle se connecte à la base avec une identité.

## Choix de nuit
1. **Jeton par la session du navigateur**, pas par une nouvelle connexion : pas de 429 de Neon Auth, et la même exigence qu'avant (l'ancien ménage demandait déjà une session).
2. **Une transaction pour le lot, un point de sauvegarde par tâche** : un seul `BEGIN` et une seule mise en place d'identité, sans qu'une erreur SQL n'emporte les autres tâches.
3. **`ep-autumn-cloud` écrit dans le code**, en plus de `NEON_PRODUCTION_HOST` : cette variable n'existe pas en CI. C'est un début de nom d'endpoint, pas un hôte complet.
4. **Messages sans aucun hôte** : plus strict que la demande (« n'afficher que l'hôte »), c'est la règle du dépôt (journaux publics).
5. **Rôle vérifié dans l'URL** : `DATABASE_URL` (propriétaire) est visible du processus Playwright en CI ; le ménage la refuse même posée par erreur dans l'autre variable.
6. **Fichier à part, `e2e/task-cleanup.ts`** : testable par Vitest sans charger Playwright.
7. **Requête du balayage dans `e2e/`, pas dans `src/modules/tasks/queries.ts`** : écart à la règle 5 de la constitution, assumé, car aucun code produit n'est ajouté pour les tests. RLS active et filtre `workspace_id` présents.
8. **Attente d'un verrou bornée** : 5 s, puis 0,1 s par tâche après un premier verrou refusé. Sans borne, une transaction de l'app restée en vol ferait tomber la fixture sans liste des restes.
9. **Inventaire des pools (`tests/db/pool-inventory.test.ts`)** : `e2e/task-cleanup.ts` ajouté par son chemin exact aux fichiers qui peuvent appeler `createPool`. Conséquence directe de la décision : le ménage ouvre sa propre connexion.
10. **`e2e/` interdit d'import depuis `src/`** (eslint) : ce dossier sait maintenant écrire en base.
11. **`scripts/neon-host.mjs` non modifié** : l'audit y a trouvé un défaut (hôte encodé non décodé), fermé ici pour le ménage seulement. Le fichier est partagé avec l'app et les migrations : à traiter à part.

## Limites connues
- Des e2e lancés contre une preview (`E2E_BASE_URL` en https) avec le `.env` de `dev` : le ménage est refusé (session d'une autre branche) et le test échoue. Ce mode n'est pas utilisé, faute de compte e2e sur les previews.
- Une création encore en vol quand un test échoue peut arriver après le ménage. Le balayage du lancement suivant la rattrape.

## Questions ouvertes
Aucune.
