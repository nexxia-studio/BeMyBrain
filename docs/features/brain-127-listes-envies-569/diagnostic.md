# Diagnostic : `e2e/listes-envies.spec.ts:569` rouge (BRAIN-127)

Établi le 2026-12-22 sur `fd720b2`. **Le test a tort, pas l'app.** Correctif dans le test seul.

## 1. Cause

Erreur identique dans les 6 tentatives des runs 50994080530 et 51013212777, à la ligne 584 (`page.evaluate`, pose du marqueur) : « Execution context was destroyed, most likely because of a navigation ».

La navigation en cause est le **rechargement de `/login` par `CspSectionGuard`** (`src/components/csp/CspSectionGuard.tsx`) :

1. session effacée, clic sur « Pro » : la Server Action `setSide` répond par une redirection vers `/login?next=/lists/wishlist` ;
2. Next la suit **côté client** (`pushState`) : l'URL change, mais le document reste celui de la Wishlist (section de CSP `lists`) ;
3. `/login` est de la section `default` : le garde-fou appelle `location.reload()` ;
4. le test, qui n'attendait que l'URL, agit entre 2 et 3, dans un document qui va disparaître.

Chronologie locale (build de production, base `dev`, hôte vérifié avant), temps depuis le clic :

| Étape                        | Naturel | Document `/login` ralenti de 3 s | Témoin depuis `/settings` |
| ---------------------------- | ------- | -------------------------------- | ------------------------- |
| Réponse de l'action          | 70 ms   | 68 ms                            | 72 ms                     |
| `pushState` vers `/login`    | 72 ms   | 73 ms                            | 74 ms                     |
| Demande du document `/login` | 82 ms   | 83 ms                            | aucune                    |
| Document neuf, `type=reload` | 98 ms   | 3103 ms                          | aucun                     |
| `page.evaluate`              | passe   | contexte détruit                 | passe                     |

Le témoin part d'une page de section `default` : pas de changement de section, donc pas de rechargement.

`reseau.txt` des deux runs concorde : aucune requête lente, en échec ou sans réponse, et la dernière ligne est toujours `NAVIGATION /login` (le `pushState`). Il ne montre pas le rechargement lui-même : le test meurt avant. C'est la chronologie locale qui le prouve.

## 2. Reproduction, avant correctif

| Conditions                                                | Rouges      |
| --------------------------------------------------------- | ----------- |
| Sans retard                                               | 1 sur 6     |
| Processeur du navigateur ralenti ×6                       | **6 sur 6** |
| Document `/login` retardé de 3 à 6 s, action non retardée | 2 sur 6     |
| Server Actions retardées de 3 à 6 s                       | 0 sur 4     |
| Actions et document retardés                              | 0 sur 4     |

Tous ces rouges ont l'erreur et la ligne de la CI. Retarder l'action **ne reproduit pas** l'échec : la course a lieu après sa réponse. Explication probable, non vérifiée dans Playwright : `toHaveURL` espace ses lectures quand l'attente dure, et tombe rarement dans la courte fenêtre entre `pushState` et rechargement.
Une machine lente élargit cette fenêtre, ce qui est cohérent avec la CI (2 cœurs), sans mesure du processeur en CI.

## 3. Depuis quand

**Depuis #38** (`0023d8f`, 2026-12-07), qui a ajouté `CspSectionGuard`. Ni #37 ni #46.

| Runs complets                                         | Rouge à toutes les tentatives | Instable | Vert |
| ----------------------------------------------------- | ----------------------------- | -------- | ---- |
| Avant #38 (3 runs, 5 au 7 décembre)                   | 0                             | 0        | 3    |
| `main` de #38 à #45 exclu (14 runs, 8 au 21 décembre) | 6                             | 3        | 5    |
| Branche de #37 (50918748278)                          | 0                             | 1        | 0    |
| Branche de #46 (50925500424)                          | 0                             | 0        | 1    |
| `main` à `fd720b2` (2 runs)                           | 2                             | 0        | 0    |

L'échec n'est donc pas devenu systématique avec une fusion récente : il était déjà rouge à toutes ses tentatives les 8, 9, 11, 12, 13 et 20 décembre. Deux rouges de suite sur `fd720b2` ne suffisent pas à montrer une aggravation. #37 a seulement déplacé le fichier de la part 2 à la part 1.

## 4. Tests de langue

- L'étape « E2E langue » est sautée (`skipped`) dès que « E2E ordinateur et mobile » échoue dans la même part : elle n'a pas de condition `if` (`.github/workflows/e2e.yml`).
- **La part 1 n'a plus aucun test de langue** depuis #37 (`scripts/ci/e2e-parts.json`). Une fois :569 vert, l'étape y tournera mais affichera « Aucun fichier pour cette passe ».
- Les tests de langue réellement perdus le sont ailleurs, pour d'autres échecs :

| Run         | Part | Test de langue non joué | Échec qui le bloque                    |
| ----------- | ---- | ----------------------- | -------------------------------------- |
| 50994080530 | 3    | `changer-de-langue`     | `todo-pro-selecteurs.spec.ts:148`      |
| 51013212777 | 2    | `todo-langue`           | `listes-partage.spec.ts:281` et `:368` |

Corriger :569 ne les fera pas revenir. Dans 50994080530, la part 1 avait aussi trois échecs de `todo-kanban.spec.ts` (`:798` deux fois, `:508`) : elle serait restée rouge.

## 5. Qui a tort

Le test. Recharger en sortant de `/lists/*` est voulu : `docs/features/listes-navigation/spec.md`, décision 3 (« En sortant, elle recharge aussi », `redirect()` compris), et ADR-011, point 8.

Limite de l'app, hors de ce ticket : le formulaire de connexion est visible avant le rechargement. Si `/login` met plusieurs secondes à répondre, ce qui y est déjà saisi devrait être perdu (déduit de la chronologie, non joué).

## 6. Correctif et preuve

Après l'URL, le test attend que `<html data-csp-section>` vaille `default` (seul le document rechargé la porte ; elle est restée à `lists` pendant les 3 s d'attente ; constat mesuré, pas une garantie de Next : si cela changeait, le test redeviendrait rouge ou instable, pas faussement vert), puis l'événement `load`. Aucun délai relevé, aucune nouvelle tentative, aucune quarantaine.

En local, délais de la CI (`CI=1`), `--retries=0` :

| Conditions                                       | Résultat          |
| ------------------------------------------------ | ----------------- |
| Actions et document `/login` retardés de 3 à 6 s | 10 verts de suite |
| Processeur ralenti ×6 (6 rouges sur 6 avant)     | 10 verts de suite |
| Document `/login` seul retardé                   | 10 verts de suite |

Une première exécution des deux premières séries, lancées en parallèle, a donné 9 sur 10 et 7 sur 10. Les 4 rouges étaient à la connexion initiale (ligne 573), avec 4 réponses 429 de Neon Auth au journal du serveur : limite de débit due au parallélisme. Rejouées l'une après l'autre : aucun 429, 20 verts sur 20.

La fixture de retard était temporaire : elle n'est pas dans la branche. Pas de suite complète ni de run de CI complet joué pour ce correctif.
