# Plan — Mode sombre (BRAIN-77) + BRAIN-104

**Spec** : `spec.md` · **Branche** : `feat/mode-sombre` · **Créé le** : 2026-11-30

## Tâches
- [x] **1. BRAIN-104 : « Moyenne » tronqué à 390 px et titre de la page invitée en français**
  - Fichiers : `src/components/wishlist/WishlistForm.tsx`, `src/modules/shopping/{list-name,queries}.ts`, `src/app/l/[token]/page.tsx`, `messages/{fr,en}.json`
  - Test d'abord : test unitaire du libellé de liste par défaut traduit ; e2e/mesure 390 px des priorités du formulaire Wishlist (scrollWidth ≤ clientWidth)
  - Fini quand : mesure au navigateur, « Moyenne » entier ; `/l/*` en anglais affiche le nom traduit
- [x] **2. Résoudre le thème (cookie, système, défaut)**
  - Fichiers : `src/lib/theme-preference.ts` (+ test), `src/lib/theme.ts`
  - Test d'abord : `light`/`dark`/`system`/absent/inconnu → `data-theme` et `themeColor`
  - Fini quand : fonctions pures testées
- [x] **3. Tokens sombres, sans couleur en dur**
  - Fichiers : `src/app/globals.css`, `DESIGN.md` (§ 2, § 10, front matter), `tests/design/tokens.test.ts`, `src/lib/theme.ts`
  - Test d'abord : les deux blocs sombres identiques ; chaque token du `:root` redéfini ; clair inchangé (hash du bloc `:root` clair)
  - Fini quand : tokens sombres posés, `color-scheme: dark`, tuile « Aujourd'hui » seule tuile pleine
- [x] **4. Layout serveur : data-theme, viewport, manifeste**
  - Fichiers : `src/app/layout.tsx`, `src/app/manifest.ts`, tests de layout
  - Fini quand : pas de flash (HTML servi avec `data-theme`), `theme-color` par `media`, CSP inchangée
- [x] **5. Bascule Clair / Sombre / Système dans Réglages**
  - Fichiers : `src/app/(app)/settings/page.tsx`, `src/components/settings/ThemePicker.tsx`, `src/lib/theme-cookie.ts`, `messages/{fr,en}.json`, `e2e/mode-sombre.spec.ts` (@smoke)
  - Fini quand : la bascule agit à l'instant et survit au rechargement ; i18n FR/EN
- [x] **6. Contrastes AA sur verre, deux thèmes**
  - Fichiers : `tests/design/contrast.test.ts`, `src/components/tasks/priority-icons.test.ts`
  - Fini quand : test vert pour texte principal, secondaire, priorités, chips, on-primary sur verre
- [x] **7. Revue des écrans à 390 px, correctifs**
  - Fichiers : composants des écrans listés dans la spec ; `scripts/theme-screenshots.mts`
  - Fini quand : captures des deux thèmes, aucune couleur en dur restante

## Corrections QA
## Terminé
