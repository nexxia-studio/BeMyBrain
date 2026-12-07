# Spec — E2E complets en 4 parties (BRAIN-103) + diagnostic du kanban (BRAIN-102)

**Créée le** : 2026-11-30 (session de nuit, Sonnet) · **Statut** : validée (consigne d'Antoine) · **Plan** : `plan.md`

## Objectif
Faire passer la suite e2e complète sous 35 min de bout en bout (cible révisée le 2026-12-01, d'abord 25 min) en la découpant en 4 parties parallèles (2 ont été essayées, trop longues : le plan Neon gratuit plafonne le projet à 10 branches, 422 au-delà, cf. docs/gotchas.md), chacune sur sa propre branche Neon éphémère et son propre compte e2e, et établir pour chacun des 11 échecs de `e2e/todo-kanban.spec.ts` si la cause est le test ou l'app.

## Hors périmètre
- Corriger l'app (BRAIN-102) : si la cause est l'app, on écrit le diagnostic, on ne corrige pas.
- Changer le smoke bloquant de `ci.yml`.

## Critères d'acceptation
- [ ] `e2e-complet.yml` lance 4 jobs (matrice ; fichiers répartis par durée dans `scripts/ci/e2e-parts.json`, voir « suite 3 »), chacun avec sa branche Neon `ci/e2e-<run>-<i>` et son compte e2e (courriel distinct).
- [ ] Un job de fin fusionne les rapports (blob reporter + `merge-reports`) et publie le résumé de durées ; le champ « fichiers » du déclenchement manuel reste valable (pas de sharding si renseigné, ou sharding sur la liste).
- [ ] Les 4 branches Neon sont supprimées en fin de run, même en échec.
- [ ] Aucun secret dans les journaux (`::add-mask::`, pas de `vars.*` pour une valeur sensible), verrous de `scripts/ci/workflows.test.ts` respectés.
- [ ] Durée de la suite complète ≤ 35 min de bout en bout (révisé le 2026-12-01), mesurée sur la PR.
- [ ] BRAIN-102 : chaque échec kanban classé test/app avec preuve ; `qa-report.md` du dossier concerné mis à jour.

## Données et sécurité
- [security] : workflow de CI, secrets Neon. Reviewer puis security-auditor.
- Pas de migration, pas de table.

## Choix de nuit
- **Champ « fichiers »** : renseigné = UNE seule part (`plan` renvoie `[1]`, `shard_count=1`, sans répartition) qui joue la liste telle quelle (au plus 10 fichiers, déjà validée). Plus simple et sûr que de découper la liste ; vide = 4 parts. Un job `plan` lit la saisie par `env:` seulement.
- **Branches** : `ci/e2e-<run_id>-<i>`, TTL 2 h ; la suppression boucle sur 1 à 4 quel que soit le plan (branche absente : rien à faire).
- **Comptes** : `e2e-account.mjs --part <i>` donne `e2e-<run>-<essai>-p<i>@…` ; mot de passe aléatoire par appel, masqué.
- **Limite Neon Auth** : départs échelonnés de 20 s par part (`(i-1)*20`) avant l'inscription ; délai non mesuré, à réajuster à la première exécution réelle.
- **Création des branches** (premier run, 46533385613) : 4 créations simultanées depuis `test` ont donné HTTP 422 sur `POST /branches` (part 2). Correctifs : départ décalé de 15 s × (part−1) avant `create`, et `neon-branch.mjs` réessaie ce seul 422 (3 tentatives, 5 s × 2^n + jitter, corps jamais lu ni affiché). Cause du 422 non établie (corps volontairement non lu) : si le réessai ne suffit pas, créer les branches dans un job unique avant la matrice.
- **Blobs, étapes de fin** : rassembler, nettoyer et envoyer ne tournent que si le compte e2e a été créé (`steps.account`), sinon le nettoyage échouait en « Variables obligatoires absentes » et masquait la vraie cause. Aucun envoi sans nettoyage réussi (inchangé). Chaque branche a son propre Neon Auth, la limite est peut-être par branche.
- **Découpage (remplacé en suite 3 par une répartition fixe par fichier)** : `--shard=i/4` sur la passe desktop+mobile ET sur la passe langue. Les projets de connexion (dépendances) sont rejoués sur chaque part (vérifié dans le code de Playwright 1.65). Découpage par nombre de tests, pas par durée.
- **Blobs** : un dossier et un nom par passe (le reporter vide son dossier), copiés dans un dossier unique, **nettoyés et vérifiés** (`scripts/ci/scrub-blob.mjs`), puis artefact `blob-report-<i>` (1 jour). Pourquoi : dépôt public, artefacts lisibles par tous, `::add-mask::` ne les protège pas, et Playwright journalise les valeurs des `fill` (courriel et mot de passe du compte e2e) et les captures ARIA (courriel, URL `/l/<jeton>`). Le script remplace par `***` les valeurs de l'environnement (compte e2e, `SEED_OWNER_USER_ID`, URL de base) et des motifs (URL postgres, hôtes `ep-`, `/l/<jeton>`, cookies et en-têtes de session), rezippe, relit : échec (valeur restante, fichier binaire qui en contient une, zip illisible) = pas d'envoi, job rouge, sans afficher la valeur. Formes brute, JSON et URL nettoyées ; formes base64 et base64url seulement vérifiées (échec si l'une reste : pas d'envoi).
- **Pas de rapport HTML en artefact** : il embarquerait erreurs et captures ARIA ; `merge-reports` ne garde que le verdict et le résumé des durées (JSON), et n'a aucun secret.
- **Connexion du setup par `request`** : non faite. `signIn` passe par l'écran (Server Action de Neon Auth, cookies posés par le serveur) ; la rejouer par `request` demande de dupliquer ce flux et sortirait du périmètre ; le nettoyage couvre le risque.
- **Smoke** : inchangé (`shard` 0 par défaut, durées par passe conservées, aucun artefact).
- Actions : `upload-artifact` v7.0.2 et `download-artifact` v8.0.2, SHA lus par l'API GitHub (tags de commit).

## Durée : options pour passer sous 25 min (non implémentées)
Premier run : parts de 19, 31 et 27 min (part 2 tombée). Constats dans le code : aucun `serial`, `beforeAll` ni `afterAll` dans `e2e/` ; `fullyParallel: false` donc **le fichier est l'unité de découpage** ; `todo-kanban.spec.ts` seul pèse 32 tests sur ~130 (puis listes-courses 13, listes-partage 11, listes-envies 10). Une part qui reçoit le kanban plus d'autres gros fichiers déborde, quel que soit le mode de découpage.
1. **`shardingMode: 'round-robin'`** : NON activé. Il redistribue les fichiers un par un au lieu de blocs contigus, ce qui rééquilibre un peu, mais chaque part verrait d'autres voisins sur son compte (restes d'un test interrompu, rayons, liens de partage, catégories : cf. docs/gotchas.md) ; l'absence de dépendance d'état entre fichiers n'est pas établie, seulement l'absence de `serial`. Gain incertain (le kanban reste un bloc de ~1/4 de la suite (kanban scindé en deux fichiers depuis : `todo-kanban.spec.ts` et `todo-kanban-glisser.spec.ts`)).
2. **6 parts** (`plan` renvoie `[1..6]`, `shard_count` 6, boucle de suppression 1 à 6, `^[1-8]$` déjà admis) : le plus simple, gain probable (~19 min visés). Risques : 6 branches Neon et 6 comptes simultanés, limite de débit Neon Auth (échelonnement de 20 s × 5 = 100 s pour la dernière part, à revoir), 422 de création (voir plus haut), coût de minutes Actions (+50 %, chaque part rejoue installation, build et Chromium, ~5 min).
3. **Équilibrage par durée** : `e2e-durations.mjs` lit déjà les durées par test ; un script pourrait répartir les FICHIERS (liste passée à Playwright, comme le run ciblé) selon les durées du dernier run nocturne. Le plus efficace (le kanban seul sur une part), mais il demande de conserver les durées entre runs (artefact ou cache) et un plafond de 10 fichiers par part n'est plus valable.
4. **Scinder `todo-kanban.spec.ts`** en deux fichiers : fait baisser le plafond d'une part sans rien changer au CI ; à faire avant 3.
Avis : mesurer le prochain run avec les départs échelonnés, puis 6 parts + scission du kanban ; équilibrage par durée seulement si ça ne suffit pas.

## Choix de nuit (suite, 2026-12-01)
- Cause du 422 confirmée par Antoine : 10 branches max, 5 occupées en permanence. Décision : 2 parts, groupe de concurrence commun `e2e-complet-suite` (`cancel-in-progress: false`, une seule suite à la fois), `todo-kanban.spec.ts` scindé en deux fichiers sans toucher aux tests, délai de 55 min par part (jamais mesuré).
- Limites assumées : GitHub ne garde qu'un run en attente par groupe, donc un run en attente (cron de nuit, autre PR) peut être remplacé et apparaître « Cancelled » : le relancer. Une étiquette sans rapport posée sur une PR déjà étiquetée relance une suite complète.

## Choix de nuit (suite 2, 2026-12-01)
- Run à 2 parts : rouge, 55 min par part atteints. Mesures : 27 s par test en moyenne, suite d'environ 90 min cumulées ; calcul Neon à 1 unité sans gain (16,9 min contre 15,6 min). Décision d'Antoine : retour à 4 parts (groupe de concurrence conservé, délai 40 min par part), givre du tableau de bord et de la liste joué en mobile seulement, 3 tests « démo fermée » retirés (couverts par `tests/build/no-demo.test.ts`). Scénario 2 du kanban (BRAIN-102) et nettoyage de `listes-partage` (BRAIN-107) non touchés.

## Choix de nuit (suite 3, 2026-12-01)
Run à 4 parts découpées par `--shard` (46713265671) : rouge, parts à 10,7 / 29,2 / 19,3 min et une quatrième annulée au délai. Playwright 1.65 n'a PAS de découpage par durée (`shardingMode` absent de cette version ; seuls `--shard` par nombre de tests et `PWTEST_SHARD_WEIGHTS`, aussi par nombre de tests). Décisions d'Antoine :
- **Répartition fixe par fichier** : `scripts/ci/e2e-parts.json` (une entrée par fichier : sa part et sa durée en secondes), lue par l'étape « Choisir les fichiers de la part » de `e2e.yml` (mêmes listes que le run ciblé, mode `files`, plus aucun `--shard`). Calculée par `scripts/ci/e2e-parts.mjs` (le plus long d'abord dans la part la moins chargée). Charges initiales : 1331 / 1320 / 1317 / 1316 s, soit environ 22 min de tests par part (estimation : les durées de la part 2 du run 46713265671 n'existent pas, annulée ; ses fichiers sont estimés d'après leur durée moyenne par test).
- **Mise à jour de la répartition** : après un run complet VERT (les 4 blobs), `merge-reports --reporter=json` puis `node scripts/ci/e2e-parts.mjs merged.json > scripts/ci/e2e-parts.json` ; un fichier non mesuré garde sa durée notée. À refaire quand un fichier e2e est ajouté (le test `e2e-parts.test.ts` refuse un fichier sans part), quand un fichier devient lent, ou quand une part dépasse la moyenne de plus de 15 %.
- **Navigateur en cache** (`actions/cache`, clé `playwright-<os>-<version de Playwright>`) : l'installation de Chromium avait pris 310 s sur une part.
- **422 de création de branche** : `neon-branch.mjs` réessaie pendant 10 min au plus (5 s doublées, plafonnées à 60 s, jitter), message sans corps de réponse, puis échoue avec un texte clair.
- **Scénario 2 du kanban** en `test.fixme` (BRAIN-102), corps inchangé.
- **Délai** : 60 min par part, 50 min pour l'étape Playwright (45 min par part jusqu'au 2026-12-07 : une part trop longue était annulée avec le job, sans résultat ni résumé réseau ; BRAIN-119). Cible : 35 min au plus de bout en bout (≈ 2 min 15 s fixes + 22 min de tests + réessais).

## Choix de nuit (suite 4, 2026-12-01)
- Run 46745088206 : parts 2 à 4 vertes (26 à 37 min), part 1 annulée à 45 min (échecs avec nouvelles tentatives dans `todo-kanban.spec.ts`, BRAIN-102). Décision d'Antoine : pas d'autre `test.fixme`.
- Cache Playwright restauré AVANT la branche Neon, `pnpm install` et tout secret (`actions/cache/restore` : seule l'extraction est hors de portée des secrets ; la vraie barrière est la portée des caches GitHub, un cache de PR n'étant lisible que par cette PR ; version lue dans `pnpm-lock.yaml` sans lancer de code), sauvegardé juste après l'installation de Chromium (`actions/cache/save`) ; risque résiduel accepté : `pnpm install`, migration, seed et build ont tourné avant (sur `main`, une dépendance compromise pourrait déposer un binaire, elle a déjà les secrets).
- `e2e-parts.json` recalculé d'après ce run. Durée de `todo-kanban.spec.ts` = 2500 s : BORNE BASSE déduite de la part 1 annulée (≈ 43 min de tests), seule valeur non mesurée ; le fichier est seul dans sa part car il pèse plus que la moyenne des autres. Charges : 2500 / 1649 / 1646 / 1640 s. Tant que ses échecs durent, la part 1 reste proche du délai de 45 min : la cible de 35 min dépend de BRAIN-102.

