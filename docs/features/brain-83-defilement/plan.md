# Plan — BRAIN-83 Défilement

**Spec** : `spec.md` · **Branche** : `feat/brain-83-defilement` · **Créé le** : 2026-11-29

Aucune dépendance ajoutée, aucune migration, aucune tâche `[security]`. Relecture en deux blocs : 1–2, puis 3–6.

## Tâches
- [ ] **1. Règle de visibilité de la barre (fonction pure)**
  - Fichiers : `src/components/shell/tab-bar-visibility.ts`
  - Test à écrire d'abord : `tab-bar-visibility.test.ts` — « cache après 8 px vers le bas ; revient en remontant seulement sous un écran du haut ; toujours visible à `scrollY` ≤ 0 ; jamais cachée si la page ne défile pas ; forcée visible si bloquée (clavier, feuille, menu) ; sauts de `scrollY` ignorés pendant un blocage »
  - Fini quand : `nextVisibility(state, { scrollY, viewportHeight, scrollHeight, blocked })` couvre toutes les règles de la spec, tests verts.

- [ ] **2. Barre qui se cache au défilement**
  - Fichiers : `src/components/shell/use-tab-bar-visibility.ts` (écoute `scroll` passive + `requestAnimationFrame`, `resize`, blocage = `activeElement` éditable ou `[role=dialog|menu|listbox]` ouvert, relu par `MutationObserver` + `focusin/focusout`), `src/components/shell/TabBarVisibility.tsx` (contexte : visible/caché, lu par la barre et le bouton rond), `TabBar.tsx`, `src/app/(app)/layout.tsx`, `src/app/globals.css` (transition `translate`, 250 ms `--ease-out-expo` ; rien en mouvement réduit)
  - Test à écrire d'abord : `use-tab-bar-visibility.test.ts` et `TabBar.test.tsx` — « défilement simulé → `data-hidden` et `inert` posés ; dialogue monté ou champ focalisé → visible ; inactif sur ordinateur »
  - Fini quand : tests verts ; e2e `e2e/shell-defilement.spec.ts` (projet mobile, page longue de tâches, page Réglages courte) ; lire `getComputedStyle(el).translate` (gotcha Tailwind v4).

- [ ] **3. Bouton rond et saisie des Courses (composant)**
  - Fichiers : `src/components/shopping/AddItemLauncher.tsx` (bouton rond + relais toujours monté + `QuickAddField` en mode « ouvert/fermé » avec « Fermer »), `QuickAddField.tsx` (prop `onClose`, fermeture sur Échap et sur sortie de focus champ vide via `leavesForm`, position fixe au-dessus du clavier), `messages/{fr,en}.json` (« Ajouter un article », « Fermer »)
  - Test à écrire d'abord : `AddItemLauncher.test.tsx` — « le tap focalise le relais de façon synchrone puis le vrai champ ; Entrée ajoute et garde le focus ; Fermer / Échap / sortie champ vide ferment et rendent le focus au bouton ; champ non vide reste ouvert ; bouton masqué pendant la saisie ; position suit la barre (`data-tabbar-hidden`) »
  - Fini quand : tests verts, aucun import de `src/app/(app)` (verrou du bundle invité).

- [ ] **4. Branchement Courses et page invitée** (après réponse aux questions ouvertes 1 et 2)
  - Fichiers : `src/components/shopping/ShoppingQuickAdd.tsx` / `ShoppingList.tsx` (bouton rond sous 1024 px, champ collant au-dessus), `GuestList.tsx`, `src/app/l/[token]/page.tsx`, `globals.css` (réserve bas de liste = bouton + marge ; `--toast-above-field` recalculé au-dessus du bouton), `RemovedToast.tsx`
  - Test à écrire d'abord : `ShoppingList.test.tsx`, `GuestList.test.tsx`, `RemovedToast.test.tsx` — « mobile : bouton rond, pas de champ collant ; ordinateur : champ collant ; réserve de bas de liste posée ; bulle au-dessus du bouton »
  - Fini quand : tests verts.

- [ ] **5. e2e Courses et partage**
  - Fichiers : `e2e/listes-courses.spec.ts`, `e2e/listes-partage.spec.ts`
  - Test : ajout enchaîné par le bouton rond (3 articles, champ focalisé après chacun), fermeture, dernier article visible au-dessus du bouton à 390 px ; même parcours sur `/l/<jeton>`.
  - Fini quand : `--project=mobile` et `--project=desktop` verts sur ces fichiers (base `dev`, rouges attendus de `docs/handoff.md` mis à part).

- [ ] **6. Charte et critique**
  - Fichiers : `DESIGN.md` (§ 5 Barre d'onglets : comportement au défilement ; « Champ collant » → bouton rond des Courses ; § 7 : transition de la barre), `.impeccable/design.json` si concerné
  - Test : `tests/design/tokens.test.ts` reste vert ; anti-slop puis `/impeccable critique` sur Courses mobile.
  - Fini quand : critique sans point bloquant, DESIGN.md à jour.

## Corrections QA

## Terminé
