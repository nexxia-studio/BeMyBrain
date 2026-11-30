# Spec — E2E complets en 4 parties (BRAIN-103) + diagnostic du kanban (BRAIN-102)

**Créée le** : 2026-11-30 (session de nuit, Sonnet) · **Statut** : validée (consigne d'Antoine) · **Plan** : `plan.md`

## Objectif
Faire passer la suite e2e complète sous 25 min en la découpant en 4 parties parallèles, chacune sur sa propre branche Neon éphémère et son propre compte e2e, et établir pour chacun des 11 échecs de `e2e/todo-kanban.spec.ts` si la cause est le test ou l'app.

## Hors périmètre
- Corriger l'app (BRAIN-102) : si la cause est l'app, on écrit le diagnostic, on ne corrige pas.
- Changer le smoke bloquant de `ci.yml`.

## Critères d'acceptation
- [ ] `e2e-complet.yml` lance 4 jobs (matrice Playwright `--shard=i/4`), chacun avec sa branche Neon `ci/e2e-<run>-<i>` et son compte e2e (courriel distinct).
- [ ] Un job de fin fusionne les rapports (blob reporter + `merge-reports`) et publie le résumé de durées ; le champ « fichiers » du déclenchement manuel reste valable (pas de sharding si renseigné, ou sharding sur la liste).
- [ ] Les 4 branches Neon sont supprimées en fin de run, même en échec.
- [ ] Aucun secret dans les journaux (`::add-mask::`, pas de `vars.*` pour une valeur sensible), verrous de `scripts/ci/workflows.test.ts` respectés.
- [ ] Durée de la suite complète < 25 min, mesurée sur la PR.
- [ ] BRAIN-102 : chaque échec kanban classé test/app avec preuve ; `qa-report.md` du dossier concerné mis à jour.

## Données et sécurité
- [security] : workflow de CI, secrets Neon. Reviewer puis security-auditor.
- Pas de migration, pas de table.

## Choix de nuit
- **Champ « fichiers »** : renseigné = UNE seule part (`plan` renvoie `[1]`, `shard_count=1`, pas de `--shard`) qui joue la liste telle quelle (au plus 10 fichiers, déjà validée). Plus simple et sûr que de découper la liste ; vide = 4 parts. Un job `plan` lit la saisie par `env:` seulement.
- **Branches** : `ci/e2e-<run_id>-<i>`, TTL 2 h ; la suppression boucle sur 1 à 4 quel que soit le plan (branche absente : rien à faire).
- **Comptes** : `e2e-account.mjs --part <i>` donne `e2e-<run>-<essai>-p<i>@…` ; mot de passe aléatoire par appel, masqué.
- **Limite Neon Auth** : départs échelonnés de 20 s par part (`(i-1)*20`) avant l'inscription ; délai non mesuré, à réajuster à la première exécution réelle. Chaque branche a son propre Neon Auth, la limite est peut-être par branche.
- **Découpage Playwright** : `--shard=i/4` sur la passe desktop+mobile ET sur la passe langue (`--pass-with-no-tests`, 4 fichiers seulement). Les projets de connexion (dépendances) sont rejoués sur chaque part (vérifié dans le code de Playwright 1.65). Découpage par nombre de tests, pas par durée.
- **Blobs** : un dossier et un nom par passe (le reporter vide son dossier), copiés dans un dossier unique, **nettoyés et vérifiés** (`scripts/ci/scrub-blob.mjs`), puis artefact `blob-report-<i>` (1 jour). Pourquoi : dépôt public, artefacts lisibles par tous, `::add-mask::` ne les protège pas, et Playwright journalise les valeurs des `fill` (courriel et mot de passe du compte e2e) et les captures ARIA (courriel, URL `/l/<jeton>`). Le script remplace par `***` les valeurs de l'environnement (compte e2e, `SEED_OWNER_USER_ID`, URL de base) et des motifs (URL postgres, hôtes `ep-`, `/l/<jeton>`, cookies et en-têtes de session), rezippe, relit : échec (valeur restante, fichier binaire qui en contient une, zip illisible) = pas d'envoi, job rouge, sans afficher la valeur. Limite : formes brute, JSON et URL cherchées, pas le base64.
- **Pas de rapport HTML en artefact** : il embarquerait erreurs et captures ARIA ; `merge-reports` ne garde que le verdict et le résumé des durées (JSON), et n'a aucun secret.
- **Connexion du setup par `request`** : non faite. `signIn` passe par l'écran (Server Action de Neon Auth, cookies posés par le serveur) ; la rejouer par `request` demande de dupliquer ce flux et sortirait du périmètre ; le nettoyage couvre le risque.
- **Smoke** : inchangé (`shard` 0 par défaut, durées par passe conservées, aucun artefact).
- Actions : `upload-artifact` v7.0.2 et `download-artifact` v8.0.2, SHA lus par l'API GitHub (tags de commit).
