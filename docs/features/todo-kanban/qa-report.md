## QA — todo-kanban — 2026-11-27

Cible : branche `feat/todo-kanban`, HEAD `fb50d5f`, rejoué sur `a636cbc`, build de production (`pnpm build` puis `next start -p 3100`), compte e2e, base de développement. Serveur arrêté par son PID en fin de passe.

Méthode : `playwright-cli` n'est pas installé sur la machine. Les scénarios sont joués avec Playwright (Chromium ; iPhone 15 en émulation sur Chromium) de deux façons : (1) les parcours e2e du dépôt qui correspondent aux scénarios (68 tests, `desktop` + `mobile`, 1 worker, puis `langue`), (2) des scripts hors dépôt (`/tmp/qa-scripts/`) pour la géométrie, le clavier, le renommage au tap sur mobile et le tableau en anglais. Captures dans `docs/features/todo-kanban/qa/final/`. Console et requêtes 4xx/5xx relevées sur les trois largeurs : aucune.

| # | Scénario | Résultat | Preuve |
|---|---|---|---|
| 1 | Faire avancer une tâche (desktop + mobile) | PASS | e2e scénario 1, desktop et mobile |
| 2 | Ranger une colonne, filtre d'espace (desktop + mobile) | PASS | e2e scénario 2 et variante Pro, desktop et mobile |
| 3 | Terminer et annuler (desktop + mobile) | PASS | e2e scénario 3 `@desktop` et `@mobile` |
| 4 | Échec d'enregistrement (desktop) | PASS | e2e scénario 4, deux variantes (réseau coupé puis Réessayer, dépôt refait) |
| 5 | Clavier (desktop) | PASS (rejeu a636cbc) | e2e scénario 5 vert ; script 1280 et 1920 px ; `qa/final/clavier-1280-apres-fix.png`, `clavier-1920-apres-fix.png` |
| 6 | Renommer d'un tap (desktop + mobile) | PASS | desktop : e2e « titre modifié d'un clic » ; mobile 390 px : script (tap carte, tap titre, Entrée, titre changé) `mobile-detail.png`, `mobile-renomme.png` |
| 7 | Sous-tâches sur le tableau (desktop + mobile) | PASS | e2e scénario 7, desktop et mobile |
| 8 | Transformer en sous-tâche (desktop + mobile) | PASS | e2e `todo-parente` scénario 8, desktop et mobile |
| 9 | Bloquer (desktop + mobile) | PASS | e2e `todo-relations` scénario 9, desktop et mobile |
| 10 | Corbeille (desktop) | PASS | e2e scénario 10 + `todo-sous-taches-corbeille` |
| 11 | Langue | PASS | e2e `todo-langue` (liste, détail, corbeille) + script : tableau en anglais à 1280 px (colonnes « TO PLAN / TO DO », interrupteurs « Subtasks / Hide completed subtasks », « Overdue », aria-label « Canceled, no cards, expand »), aucun texte français d'interface ; langue du compte remise en français ; `anglais-tableau-1280.png` |
| N | Nouveauté : tableau sans plafond, colonnes de 320 px (remises par a636cbc), fondu à droite | PASS | voir ci-dessous |

### Nouveauté du 2026-11-27 (mesures sur le build)
- 1280 px : rangée visible 959 px (de 291 à 1249), colonnes de 280 px (À planifier, À faire, En cours entières ; Terminée entamée sur 58 px ; Annulée repliée 109 px hors champ). Contenu 1309 px > 959 px : `data-more-end` posé, masque de fondu appliqué (`mask-image` linéaire). Défilé à droite : fondu à droite retiré, fondu à gauche posé. Pas de défilement horizontal de la page. `tableau-1280.png`, `tableau-1280-defile.png`.
- 1920 px : rangée 1588 px, contenu 1588 px, aucun fondu, aucun masque, les 5 colonnes tiennent (280 px chacune, Annulée 109 px). `tableau-1920.png`.
- 390 px : pas de colonnes côte à côte, barre d'onglets (À planifier, À faire, En cours, Terminée, Annulée) avec fondu à droite de la barre, aucun débordement horizontal de la page. `tableau-390.png`, `mobile-tableau.png`.
- e2e `todo-kanban-largeur` (1280 et 1920) : vert.
- Écart de formulation : à 1280 px on voit 3 colonnes entières et 0,2 de la quatrième (pas « 3,4 sur 5 ») ; le fondu est bien présent.

### Échecs détaillés
- **QA-1 (scénario 5, Clavier) : corrigé par a636cbc** (colonnes remises à 320 px, `md:w-80`). Cause confirmée : la largeur de 280 px de `fb50d5f`. Rejeu du 2026-11-27 sur le build de a636cbc :
  - e2e `scénario 5` (`--project=desktop`, 1 worker) : vert.
  - Script hors dépôt, 1280×720 et 1920×1000 : Espace puis une seule flèche droite depuis « À faire » annonce « Carte au-dessus de « En cours », position 1 sur 1. » ; Espace dépose, après rechargement la carte est dans « En cours » (0 dans « À faire »). Carte remise ensuite dans « À faire » au clavier. Console vide, aucune requête 4xx/5xx.
- Aucun autre échec.

### Rejeu de la géométrie (a636cbc)
- 1280 px : rangée 959 px, colonnes de 320 px (Annulée repliée 109 px), contenu 1469 px > 959 : `data-more-end` posé, masque de fondu appliqué ; après défilement à droite, fondu droit retiré, fondu gauche posé. Pas de débordement horizontal de la page.
- 1920 px : rangée 1588 px, colonnes de 320 px, les 5 tiennent, ni fondu ni masque.
- 390 px : une colonne à la fois (onglets), pas de débordement.
- Console et requêtes 4xx/5xx : aucune aux trois largeurs. Les mesures « 280 px » de la section précédente datent de `fb50d5f`.

### Bilan : 11/11 scénarios PASS (plus la nouveauté), aucun échec restant.

### Hors spec mais observé
- À 1920 px, le tableau (5 colonnes) occupe ~1310 px sur 1590 disponibles : ~280 px vides à droite de la colonne Annulée. Conséquence attendue du plafond levé et des colonnes fixes à 280 px ; à valider côté design.
- Le compte e2e garde 7 cartes dans « À faire » qui ne viennent pas de cette passe (« Livrer le site mwyvqmazc1qw », « Appeler le plombier… », « Préparer le déménagement mwo8… »…), restes d'anciens parcours ; non touchées.
- Scénario 6 mobile : aucun e2e du dépôt ne le joue (le parcours « titre modifié d'un clic » est `@desktop`). À ajouter si on veut le verrouiller.
- Scénario 11 : le parcours e2e `todo-langue` ne couvre pas le tableau ; vérifié ici à la main à 1280 px seulement (pas en anglais à 390 px).
- Non joués : état vide du tableau, session expirée (couvert par l'e2e « session expirée pendant un dépôt », vert), essais iPhone réels (clavier iOS), mobile en WebKit.

### Ménage
- Tâches créées par les parcours e2e : mises à la corbeille par les parcours eux-mêmes (aucun échec de nettoyage rapporté).
- Tâches créées à la main (script mobile « QA renommer… ») : 3 exécutions du script (2 interrompues par une erreur de mon script), toutes mises à la corbeille (le compteur « À faire » est revenu à 7).
- Langue du compte e2e remise en français. Serveur `next start` du port 3100 arrêté par son PID. Aucun fichier source modifié.

- Rejeu a636cbc : seule la carte déplacée au clavier a été touchée, remise dans « À faire » ; aucune tâche créée. Serveur du port 3100 laissé en place (arrêt par Antoine).

## BRAIN-102 — diagnostic des 11 échecs (2026-11-30)

Source : journal du run « E2E complets » 46465521560 (branche `tmp/e2e-kanban-main`, `workflow_dispatch`, suite complète desktop + mobile, 43 tests : 32 verts, 11 en échec après 2 reprises, mêmes valeurs aux 3 essais). Aucun artefact de trace n'est conservé ; preuves tirées des messages d'erreur et des `error-context.md` du journal. Aucun run ciblé lancé.

Cause commune : le compte e2e d'un run CI est neuf (« Créer le compte e2e » puis seed du workspace), donc **sans aucune tâche**. Les tests ont été écrits et validés sur le compte e2e de `dev`, qui garde des cartes d'anciens parcours (7 dans « À faire », voir « Hors spec mais observé » plus haut). Ils supposent trois choses que le compte neuf ne fournit pas : des clés d'ordre déjà posées dans « À faire », une colonne « À faire » haute, un tableau non vide. L'app se comporte comme la spec ; la barre d'onglets du bas (BRAIN-83) n'est pas en cause : aucun « intercepts pointer events » dans le journal (0 occurrence).

| Test | Verdict | Preuve | Action |
| --- | --- | --- | --- |
| Scénario 2, ordre dans « À faire » (desktop, mobile) | test (donnée) | `expect(orderOf)` attend `[sous-tâche, deux, un]` (arrivées en tête), reçoit exactement l'inverse `[un, deux, sous-tâche]`, aux 3 essais des 2 projets. Spec : « en tête de colonne si la colonne a déjà des clés, **sans clé sinon** » (`arrivalKeys` rend `null` quand `columnHead` est null) ; sans clé, l'ordre est `listOrder` (échéance, priorité, `createdAt` croissant), soit l'ordre de création | Corrigé dans `7736552` (clé posée à la colonne avant le test). À confirmer en CI |
| Scénario 2, filtre d'espace, côté Pro (desktop, mobile) | test (donnée) | Même inversion exacte `[lower, upper, other]` au lieu de `[other, upper, lower]`, 3 essais, 2 projets ; même cause (colonne « À faire » du côté Pro sans clé) | Corrigé dans `7736552` (même précondition). À confirmer en CI |
| Givre de chargement (desktop, mobile) | test (donnée) | Le contenu mesuré commence plus bas que le givre : desktop `y` 308 contre 252 (+56 px), mobile colonne 441 contre 328 et onglets 374 contre 261 (+113 px). `TaskBoard.tsx` affiche au-dessus des colonnes, quand aucune tâche n'existe (`boardEmpty`), le message d'état vide et le bouton « Ajouter » (`min-h-11`, `mb-3`) ; le givre ne le porte pas, à dessein (squelette générique). Le test lance `start()` sans créer de tâche : sur un compte vide, la mesure compare un tableau vide à un givre de tableau rempli | Corrigé dans `7736552` (tâche créée avant la mesure). À confirmer en CI |
| 1920 px, carte au milieu d'une colonne vide et haute (desktop) | test (donnée) | `startedBox.height` attendu > 400, reçu 242 : les colonnes sont étirées à la plus haute, ici « À faire » avec 2 cartes seulement (compte neuf) au lieu de 9 et plus | Corrigé dans `7736552` (cartes créées avant la mesure). À confirmer en CI |
| 1920 px, carte lâchée loin sous la dernière d'une colonne courte (desktop) | test (donnée) | `farBelow` (70 % de 1000 = 700) doit être < bas de la colonne (454) : colonne de 454 px au lieu d'une colonne haute | Corrigé dans `7736552` (même précondition). À confirmer en CI |
| 1920 px, glisser tenu dans la bande du bas (desktop) | test (donnée) | `bottomBand` 900 doit être < bas de la colonne (396 à 419) : « la colonne dépasse la fenêtre » faux, page non défilable | Corrigé dans `7736552` (même précondition). À confirmer en CI |
| D5 mobile, défilement vertical au doigt | test (donnée) | `room.max` (hauteur de page moins fenêtre) attendu > 0, reçu 0 : une colonne d'une carte ne fait pas défiler la page à 390 px | Corrigé dans `7736552` (précondition de hauteur de page). À confirmer en CI |
| D4 mobile, onglet coupé par le bord | inconnu (test probable) | `cut` est null : aucun onglet de la barre ne dépasse le bord droit de la barre à 12 px près. Hypothèse non prouvée : les compteurs d'un compte vide sont plus courts (0 ou 1 chiffre), les onglets tiennent donc tous. Les `error-context.md` sont pris après la corbeille de fin de test (page « Chargement des tâches… ») et ne montrent pas l'état au moment de l'échec | Mesure ajoutée au test dans `7736552`, résultat inconnu (pas de run). Pas de correctif tant qu'elle n'a pas parlé |

Bilan : 10 échecs sur 11 expliqués par un compte e2e vide (donnée de test, pas l'app) ; D4 mobile non expliqué (hypothèse non prouvée). Aucun défaut d'app établi. Mise à jour : le commit `7736552` corrige les 10 tests (préconditions de données), NON vérifié en CI : à confirmer sur le run de la PR `ci/e2e-paralleles` (label `e2e-complet`). D4 mobile reste inconnu : une mesure a été ajoutée au test, son résultat n'est pas connu. Piste commune la plus économique : une fabrique de précondition dans `e2e/todo-kanban.spec.ts` (`start()` pose dans « À faire » assez de cartes à clé d'ordre, supprimées en `afterEach`) plutôt que dix retouches ; ou semer ces cartes à l'étape « Créer le workspace du compte e2e » du workflow (autre agent).
