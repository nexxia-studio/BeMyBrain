# Partage : e2e `listes-partage.spec.ts` stables, nettoyage garanti, test de l'ancien jeton (BRAIN-107 [security])

Refs BRAIN-107. Périmètre : `e2e/listes-partage.spec.ts` seulement. Aucun fichier de `src/` touché.

## Diagnostic (tests désignés par leur nom)
| Test | Symptôme en CI (run 46916529158, tentative 2, part 2) | Cause | Test ou app |
| --- | --- | --- | --- |
| « l'invité n'a aucune option de suppression, de renommage ni de vidage, et aucun autre lien » (et, au cours des runs, « régénérer tue l'ancien lien… », le test de BRAIN-107) | le test passe, mais le nettoyage `afterEach` échoue 3 fois : `row(Riz…)` toHaveCount(0) après suppression et rechargement | La suppression d'un article est différée de 5 s côté client (`use-deferred-removal.ts`) : la bulle disparaît dès que l'envoi PART (`flush` → `setUndoable(null)`), avant que le serveur ait répondu. Le test attendait la disparition de la bulle puis rechargeait aussitôt : le rechargement coupe l'action en vol (`pagehide`), l'article reste. | Le test. L'app se comporte comme documenté (« jamais perdu à tort »). |
| « l'invité ajoute et coche sans compte ; le propriétaire voit la pastille « invité » » | échec à la dernière ligne : l'invité ne voit pas « beurre » coché dans les 15 s (reçu `false`) | Cause apparente, non prouvée : le propriétaire clique sur la case juste après `page.reload()`, la page n'a peut-être pas fini de s'hydrater (clic sans effet) ; de même les écritures de l'invité sont suivies d'un rechargement du propriétaire sans attendre la réponse du serveur. | Le test (aucune erreur côté serveur, base `guest-write` et `share` couverts). |
| tous | un article ajouté par l'invité n'était noté pour le nettoyage qu'après le rechargement du propriétaire | un échec avant ce point laissait l'article en base : il fait échouer les tests suivants en cascade | Le test |
| tous | `afterEach` partage les 60 s du test | un nettoyage lent dépasse le délai du test | Le test |

L'ancien jeton : le test manquant (« régénérer, puis ajouter avec l'ancien jeton → refusé ») est ajouté ; les tests de base `guest-read`, `guest-write`, `share.test.ts` couvraient déjà le refus (diagnostic du 01/12), pas l'e2e à travers l'écran.

## Choix de nuit
1. Cause = le test dans tous les cas : rien dans `src/`.
2. Nettoyage dans une fixture automatique `tidy` (délai propre de 120 s), comme pour le kanban (`docs/features/kanban-e2e-isoles`), hors du délai du test, exécutée même en échec.
3. Suppression : on compte les réponses des Server Actions (`next-action`) et on attend qu'elles aient toutes abouti avant de recharger ; aucun `sleep`.
4. Articles de l'invité notés dès leur ajout (`addGuestItem`).
5. Clic du propriétaire sur « beurre » : ne clique que si la case n'est pas encore cochée, jusqu'à l'état attendu ; l'invité relit ensuite (déjà en `toPass`).
6. Nouveau test « ancien jeton » : la page de l'invité reste ouverte pendant la régénération, il tente d'ajouter un article : refus (message « lien plus valide » ou page « lien invalide »), et l'article n'est jamais dans la liste du propriétaire. Le nouveau lien, lui, fonctionne.
7. Aucune hausse du délai par défaut.
8. Audit : `security-auditor` sur le diff (tâche `[security]` : test d'une garantie de sécurité, aucune écriture applicative).

## Audit `security-auditor` : SÛR
Aucun bloquant. Deux points mineurs repris : l'attente d'écriture du nouveau test ne retient que la requête qui contient le libellé (le temps réel dégradé de l'invité en émet d'autres) ; la comparaison des chemins ne les affiche plus en cas d'échec.
