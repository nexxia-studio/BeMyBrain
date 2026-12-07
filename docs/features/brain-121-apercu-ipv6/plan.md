# Plan — BRAIN-121 : l'aperçu en IPv6 ne fait plus planter le serveur

Spec : `spec.md` (diagnostic et choix de nuit). Branche : `fix/brain-121-apercu-ipv6`. Aucune migration, aucune dépendance ajoutée.

## Tâche 1 [security] — Lecture sécurisée : `lookup` asynchrone, IPv4 d'abord
**Fichiers** : `src/modules/wishlist/link-preview.ts`, `src/modules/wishlist/link-preview.test.ts`.

**Tests d'abord (rouges avant le correctif)** :
1. « hôte IPv6 seul, connexion qui échoue aussitôt → network, aucune exception non rattrapée » : `makeDeps({ "v6.example.com.": [PUBLIC_V6] })` avec un `connect` qui renvoie une cible dont le `connect()` échoue de façon synchrone (sur macOS : `ff02::1` ou `255.255.255.255`, port 443, EAFNOSUPPORT ; choisir une adresse qui échoue aussi aussitôt sous Linux, sinon en essayer plusieurs et le dire dans le rapport). Écouteur `process.on("uncaughtException")` posé pendant le test (retiré en `finally`), attendre quelques ticks après le résultat (`setImmediate`) ; attendu : `{ ok: false, reason: "network" }` et zéro exception reçue. Prouver qu'il est rouge sans le correctif.
2. « hôte mixte → IPv4 contactée en premier » : `[PUBLIC_V6, PUBLIC_B]` → `connected[0] === PUBLIC_B`. Remplace le test existant « contacte la première » (`PUBLIC_V6` d'abord).
3. « hôte mixte dont l'IPv4 échoue → IPv6 essayée ensuite » : `connected` vaut `[PUBLIC_B, PUBLIC_V6]` et le résultat est `ok`.
4. Le test existant « A publique, AAAA privée → dns, aucune connexion » reste vert (toutes les adresses vérifiées avant le tri).
5. Verrou : `lookup` ne rappelle jamais de façon synchrone (test via la vraie requête du test 1, ou test dédié qui espionne l'ordre).

**Code** :
- Dans `lookup` de `fetchOnce` : `process.nextTick(() => cb(...))` dans les deux branches (`all` et simple), commentaire qui donne la cause (erreur émise avant l'écouteur de `ClientRequest`).
- Dans `verifiedAddresses` (après la vérification de TOUTES les adresses) ou `fetchHop` : tri stable IPv4 puis IPv6 (`isIP(ip) === 4`). Aucun autre changement de la vérification.

**Fin** : `pnpm vitest run src/modules/wishlist/link-preview.test.ts src/modules/wishlist/architecture.test.ts src/modules/wishlist/ip-guard.test.ts` vert ; `pnpm typecheck` vert. Commit `fix(wishlist): lookup asynchrone et IPv4 d'abord dans l'aperçu (BRAIN-121)`.

## Tâche 2 [security] — Ajout : nom du site comme titre de repli
**Fichiers** : `src/app/(app)/lists/wishlist/actions.ts`, `src/app/(app)/lists/wishlist/actions.test.ts`, éventuellement une petite fonction pure `siteTitle(url)` dans `src/modules/wishlist/` (avec son test) si elle sert ailleurs, sinon locale à `actions.ts`.

**Tests d'abord** (dans le style de `actions.test.ts`, qui mocke déjà l'aperçu ou le réseau ; suivre son harnais) :
1. Titre vide + lien `https://www.rolex.com/...` + aperçu en échec → `wishlist.addItem` reçoit `title: "rolex.com"`, résultat `ok`.
2. Titre vide + aperçu qui donne un titre → titre de l'aperçu (inchangé).
3. Titre saisi + aperçu en échec → titre saisi.
4. `siteTitle` : `WWW.Example.COM` → `example.com` (hostname déjà en minuscules par `URL`) ; `www.www.example.com` → `www.example.com` (un seul préfixe retiré) ; domaine international en punycode → Unicode ; IP littérale → l'IP.
5. Après un aperçu en échec (`previewLink` → `{ ok: false }`), un `addWishlistItem` avec titre réussit (garantit le critère « l'ajout fonctionne après un aperçu en échec »).

**Code** : dans `addWishlistItem`, `const title = emptyTitle ? (preview?.title ?? siteTitle(link)) : raw.title;`. Mettre à jour la JSDoc (« sans titre ni aperçu de titre → nom du site »). Aucun changement de schéma ni du registre.

**Fin** : `pnpm vitest run` sur les fichiers touchés vert ; `pnpm typecheck` vert. Commit `fix(wishlist): nom du site comme titre quand l'aperçu échoue (BRAIN-121)`.

## Tâche 3 — Piège et clôture
**Fichiers** : `docs/gotchas.md` (une ligne : callback de `lookup` synchrone → `uncaughtException` sur échec immédiat de `connect`). Pas de `docs/handoff.md`.

**Fin** : suite complète une fois (`pnpm test`, `pnpm lint`, `pnpm typecheck`, e2e Wishlist), PR « fix(wishlist): l'aperçu en IPv6 ne fait plus planter le serveur (BRAIN-121) », lien de preview dans la PR. Aucune fusion.

## Relectures
- Tâche 1 : reviewer seule, puis `security-auditor`.
- Tâche 2 : reviewer seule (action serveur qui écrit), puis `security-auditor`.
