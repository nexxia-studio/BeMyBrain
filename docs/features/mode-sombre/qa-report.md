## QA — mode-sombre — 2026-11-30

Serveur : `next start` (build du worktree, cache `.next` écarté avant le build), port 3217, base `dev`, compte e2e. Chromium (Playwright). Scénarios 1 à 4 de la spec, à 390 px et en ordinateur. Captures : `qa-screenshots/` (gitignoré).

| # | Scénario | Résultat | Preuve |
|---|---|---|---|
| 1 | Suivre le système (sans cookie, `prefers-color-scheme: dark`) | PASS | 6 pages (dashboard, tâches, Courses, Wishlist, Bucket, Réglages) : pas de `data-theme`, fond `rgb(28,30,34)`, `color-scheme: dark`. HTML servi sans flash (voir ci-dessous). |
| 2 | Forcer un thème | PASS | UI à 390 px : Clair avec système sombre, fond clair `rgb(232,236,245)`, reste clair après rechargement et sur le tableau de bord ; Sombre forcé, reste sombre après rechargement ; retour à Système. e2e `mode-sombre.spec.ts` : 4 tests PASS (ordinateur et mobile). |
| 3 | Revue des écrans à 390 px, deux thèmes | PASS | 12 écrans x 2 thèmes (`qa-screenshots/theme/{light,dark}/`), tous relus en sombre pour tableau de bord, tableau, Courses, Wishlist, invité ; clair relu sur Wishlist. Aucun défaut de lisibilité ni de layout vu. Non vérifiable : survol, focus clavier, barre d'état iOS. |
| 4 | BRAIN-104 | PASS | Wishlist 390 px : « Haute / Moyenne / Un jour » entiers sur une ligne, dans les deux thèmes ; e2e `wishlist-priorites-390` PASS. `/l/<jeton>` avec navigateur en anglais : `lang="en"`, titre de liste « Groceries », rayons en anglais. |

### Vérifications transverses
- Pas de flash : HTML servi (curl, et navigateur JS désactivé, cookie `dark`, système clair) porte `<html data-theme="dark">` et le fond calculé est sombre sans exécution de script. Cookie `light` : `data-theme="light"`. Cookie `system` ou valeur inconnue : pas de `data-theme`.
- `theme-color` (HTML servi) : système ou inconnu = deux balises par `media` (`#E8ECF5` clair, `#1C1E22` sombre) ; forcé sombre = une seule `#1C1E22` ; forcé clair = une seule `#E8ECF5`. Juste après le clic sur Clair (sans rechargement), les deux balises par `media` valent `#E8ECF5` : cohérent.
- `/login` : suit le thème. `/l/<jeton>` : lien créé puis révoqué (404 ensuite), vu en en/clair-forcé/système-sombre, en/sombre-forcé/système-clair et fr/système-sombre ; thème et fond corrects.
- Console et réseau : aucune erreur console, aucune violation CSP, aucune réponse 4xx/5xx sur les pages visitées (dont `/l/*`).
- État remis propre : cookie `NEXT_THEME` retiré des contextes de test, lien de partage révoqué, données de démonstration du script de captures nettoyées (aucune erreur de nettoyage).

### Échecs détaillés
Aucun.

### Hors spec mais observé
- Le compte e2e contenait déjà des restes d'anciens runs (lignes « Lait/Sel/Pain mx… », « Casque mx… », tâches « mx… »), non créés par cette passe.
- Non joué : iPhone réel (barre d'état, clavier), survol et focus clavier.
