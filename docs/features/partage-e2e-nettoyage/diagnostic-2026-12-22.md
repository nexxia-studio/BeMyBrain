# Diagnostic : `:281` et `:368` rouges sur `main` (BRAIN-107, 2026-12-22)

**Le test a tort, pas l'app. La PR #39 couvrait déjà la cause.** Lignes citées : celles de `main` (`d32c1bb`). Dans la PR, les mêmes tests sont plus bas dans le fichier.

## 1. Ce que montrent les deux runs

| Run         | Test              | Tentatives rouges  | Erreur                                                |
| ----------- | ----------------- | ------------------ | ----------------------------------------------------- |
| 50994080530 | `:281` ordinateur | 1 sur 2 (instable) | nettoyage, ligne 207 : « Pain… » encore dans la liste |
| 51013212777 | `:281` mobile     | 1 sur 2 (instable) | même ligne, même article                              |
| 51013212777 | `:368` mobile     | 3 sur 3 (rouge)    | même ligne : « Riz… » encore dans la liste            |

Dans les cinq `reseau.txt`, la dernière requête est la même : `POST /lists/shopping -> ÉCHEC net::ERR_ABORTED`, au moment exact du rechargement du nettoyage.

## 2. Cause commune

1. Une suppression est différée de 5 s dans l'app (« Annuler »). À l'échéance, `flush` (`src/components/shopping/use-deferred-removal.ts`) cache la bulle **et** envoie la requête, dans cet ordre.
2. Le nettoyage de `main` attend la disparition de la bulle, puis recharge aussitôt.
3. Le rechargement coupe la requête en vol : l'article reste, l'assertion finale échoue.

L'app se comporte comme documenté dans ce fichier : si le navigateur coupe la requête, l'article réapparaît, il n'est « jamais perdu à tort ».

## 3. Reproduction locale

Build de production, base `dev` (hôte vérifié avant), sans clé Ably comme en CI, délais de la CI, `--retries=0`. Retard : 1 s sur chaque Server Action.

| Condition                    | `main`                                       | PR #39                                                                                |
| ---------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------- |
| Sans retard                  | 4 verts sur 4                                | non joué                                                                              |
| Processeur ralenti ×6        | 4 verts sur 4                                | 4 verts sur 4                                                                         |
| Actions retardées de 1 s     | `:281` 7 rouges sur 7, `:368` 2 rouges sur 8 | `:281` et `:368` : 10 verts de suite chacun, sur mobile et sur ordinateur (40 sur 40) |
| Actions retardées de 3 à 6 s | non joué                                     | 6 verts sur 6                                                                         |

`:368` échoue toujours à la ligne 207, comme en CI. Pour `:281`, le retard montre aussi un second défaut du test : le propriétaire recharge avant que le coche de l'invité soit enregistré (« Lait » non coché, ligne 316).

Un huitième passage de `:281` est écarté : connexion échouée après la coupure réseau décrite au § 5.

## 4. Couverture par la PR

| Défaut                                    | Parade déjà dans la PR                                          |
| ----------------------------------------- | --------------------------------------------------------------- |
| Suppression coupée par le rechargement    | le nettoyage compte les réponses des actions avant de recharger |
| Rechargement avant l'écriture de l'invité | `afterWrite` attend la réponse de l'action                      |

Trois soupçons vérifiés, sans suite :

- une réponse tardive (« Vider les cochés », révocation) comptée pour une suppression : ces feuilles ne se ferment qu'après leur réponse ;
- la demande de jeton temps réel prise pour l'ajout de l'invité : l'article ne s'affiche qu'après la réponse de l'ajout, et le test attend cet affichage ;
- la même demande, côté propriétaire, comptée pour une suppression : Next envoie les actions l'une après l'autre, et le nettoyage attend d'abord une lecture lancée après elle.

## 5. Série écartée

Une première série ordinateur (18 verts, puis 2 rouges) a été coupée vers 16 h 53 par une panne réseau du Mac : `NETWORK_DNS` et connexions Neon perdues au journal du serveur, « Pas enregistré, réessaie. » à l'écran. Elle a été rejouée en entier : 20 verts sur 20.

## 6. Test de l'ancien jeton

Audit `security-auditor` du 2026-12-22 : **sûr, aucun point bloquant**. Rien dans `main` depuis le 4 décembre ne le rend caduc. Trois renforcements appliqués :

- le refus est lu dans la réponse de l'écriture (`invalid-link`) : l'écran « lien invalide » seul pouvait venir de la relecture qui suit un ajout accepté ;
- un article témoin prouve que la liste du propriétaire est vraiment relue ;
- le même témoin prouve que le nouveau lien affiche la liste (la page d'indisponibilité répond aussi 200).

Joué après renforcement : 5 verts sur 5 sur mobile avec 1 s de retard, 2 sur 2 sur ordinateur sans retard.

Deux assertions qui auraient affiché un jeton en cas d'échec comparent maintenant des booléens.

Reste, hors de cette PR : dans `.github/workflows/e2e.yml`, les étapes « Contexte des échecs e2e » et « Journal du serveur (échec) » ne masquent pas `/l/<jeton>` dans la console publique. Portée faible : serveur local au runner, base éphémère, lien révoqué par le nettoyage.
