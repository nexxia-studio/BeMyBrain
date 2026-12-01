# Spec — Mode sombre (BRAIN-77) + BRAIN-104

**Créée le** : 2026-11-30 (session de nuit, Sonnet) · **Statut** : validée (décisions d'Antoine dans la consigne) · **Plan** : `plan.md`

## Objectif
Un second thème sombre pour BeMyBrain, suivant le système par défaut, avec une bascule provisoire Clair / Sombre / Système, sans changer le thème clair d'un pixel.

## Hors périmètre
- Réglages complets et préférence en base (BRAIN-30) : la bascule provisoire n'écrit qu'un cookie.
- Logo, typographie, nom de Bevel : seule l'ambiance de la palette inspire.
- Nouvelle dépendance (pas de next-themes).

## Critères d'acceptation
- [ ] Le clair est identique au pixel près (aucune valeur du `:root` clair ne change ; captures avant/après).
- [ ] Le sombre redéfinit les mêmes tokens sémantiques ; aucune couleur en dur dans `src/` hors `globals.css`.
- [ ] Sans cookie, le thème suit `prefers-color-scheme` ; avec cookie `clair` ou `sombre`, il le force ; valeur inconnue = système.
- [ ] Aucun flash au chargement : `data-theme` posé côté serveur depuis le cookie ; `theme-color` cohérent (liste par `media` en mode système).
- [ ] Contraste WCAG AA (4,5:1 texte, 3:1 grand texte et icônes) vérifié par test pour le texte sur verre, dans les deux thèmes.
- [ ] La bascule change le thème immédiatement et survit au rechargement.
- [ ] BRAIN-104 : « Moyenne » n'est plus tronqué à 390 px dans le formulaire Wishlist (`/lists/wishlist`, trois priorités sur une ligne) ; le titre de la page invitée suit la langue de l'app.

## Scénarios utilisateur (joués par /qa)
1. **Suivre le système** — sans cookie, émulation `prefers-color-scheme: dark` : toutes les pages en sombre, sans flash.
2. **Forcer un thème** — Réglages > Apparence : Sombre, rechargement, reste sombre ; Clair avec système sombre : reste clair.
3. **Revue des écrans à 390 px** — tableau de bord, to-do, kanban, Courses, Wishlist, Bucket List, connexion, `/l/*`, barre d'onglets, bouton « + », dans les deux thèmes.
4. **BRAIN-104** — formulaire Wishlist (`/lists/wishlist`) à 390 px, trois priorités sur une ligne (« Moyenne » entier) ; `/l/<jeton>` en anglais.

## Données et sécurité
- Aucune table, aucune migration. Cookie `NEXT_THEME` (valeurs `light|dark|system`), sans secret, posé côté client, non httpOnly (comme `NEXT_LOCALE` et le cookie des tableaux).
- Aucun script inline nouveau : la classe vient du serveur (CSP inchangée).

## UI
- Écrans : voir scénario 3. Charte : DESIGN.md (§ 2 et § 10 mis à jour dans la tâche 3).
- Tuile « Aujourd'hui » : reste la seule tuile pleine dans les deux thèmes.

## Choix de nuit
- **Emplacement de la bascule** : section « Apparence » de `/settings` (sous la langue). Accessible depuis la barre d'onglets / la barre latérale, et c'est là que BRAIN-30 la reprendra.
- **Nom du cookie et valeurs** : `NEXT_THEME` = `light` | `dark` | `system` (absent = système). Un an, `Path=/`, `SameSite=Lax`, `Secure` en https.
- **Mécanisme** : `<html data-theme="light|dark">` posé par `src/app/layout.tsx` depuis le cookie ; absent = système. CSS : bloc sombre sous `:root[data-theme="dark"]` et sous `@media (prefers-color-scheme: dark) { :root:not([data-theme]) }`, deux blocs gardés identiques par un test.
- **Barre d'état iOS** : `apple-mobile-web-app-status-bar-style: default` conservé (iOS adapte la barre au thème système) ; `theme-color` par `media` en mode système, valeur unique si thème forcé. À valider sur iPhone.
- **Palette** (approximative, à affiner) : fond `#1C1E22`, cartes `#2B2E35`, texte `#FFFFFF`, secondaire `#8A8F98`, rayons de cartes 24–28 px en sombre.
- **BRAIN-104 b** : la cause est le nom de liste par défaut « Courses » écrit en base (contenu utilisateur). Décision : le nom par défaut est affiché traduit (clé i18n) quand il vaut exactement la valeur par défaut ; un nom saisi par l'utilisateur n'est jamais traduit. Aucune écriture en base.
- **Priorités** : les quatre teintes de priorité reçoivent des variantes sombres (fond teinté, encre claire), contrastes recalculés.

## Points non traités / à valider
(alimenté en fin de feature : P2 de `/impeccable critique`, essais iPhone)
- Tâche 7 (revue à 390 px, 2026-11-30) : 12 écrans capturés dans les deux thèmes (`pnpm exec tsx scripts/theme-screenshots.mts`, serveur `next start` ; sortie `qa-screenshots/theme/`, gitignorée). Aucune couleur en dur restante dans `src/` (hors `src/lib/theme.ts`, couleurs de `theme-color`), aucun défaut visible : aucun correctif de composant nécessaire. `/login` et `/l/<jeton>` suivent le thème (`data-theme`, `color-scheme`). Non vérifiables en capture : survol, focus clavier, barre d'état iOS, sélecteur de date natif sur iPhone (essais iPhone).
- Résultats de `/impeccable critique` (2026-11-30).
  - Corrigés : P1 barre d'onglets en sombre (`tabbar-glass`, sombre seulement, quasi opaque) ; P1 cases à cocher de la tuile « Aujourd'hui » (blanches en sombre).
  - Non corrigés, P1 :
    - La barre d'onglets laisse voir le texte derrière elle aussi en CLAIR : corriger changerait le clair, interdit par la consigne. Décision d'Antoine.
    - État vide de la colonne « À planifier » du kanban : hors périmètre thème, change aussi le clair.
    - Lanceur d'ajout différent entre Courses et Wishlist/Bucket : design de la feature Listes, hors périmètre.
  - Non corrigés, P2 : relief du verre en sombre (liseré haut, palier plus clair) ; un seul aplat indigo par écran sur la Wishlist ; icônes d'onglets To-do et Listes trop proches ; icônes de priorité de la Wishlist minuscules ; date mm/dd/yyyy sur Bucket (vérifier la locale de l'input) ; connexion en sombre (champs trop creusés, pas de wordmark) ; anneau de focus à l'ouverture du détail.
  - Non corrigés, P3 : « 6 restants sur 7 » décalé de 7 px ; bouton panier sur le « … » d'une ligne ; rayon des tiroirs ; poignées de rayon trop présentes ; données de QA bruitées.
