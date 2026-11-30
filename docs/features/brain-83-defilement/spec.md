# Spec — BRAIN-83 Défilement

**Créée le** : 2026-11-29 · **Statut** : validée (2026-11-29) · **Plan** : `plan.md` · **Ticket** : BRAIN-83

## Objectif
Voir plus de liste sur iPhone, surtout pendant les courses : la barre d'onglets s'efface en défilant, et le champ collé en bas des Courses devient un bouton rond « + ».

## Hors périmètre
- Ordinateur (≥ 1024 px) : pas de barre d'onglets ; le champ collant des Courses y reste tel quel (clavier physique, place disponible).
- Le « + » central de la barre d'onglets (ajout rapide) : inchangé.
- Aucune donnée, aucune migration, aucune action serveur touchée. Aucune dépendance ajoutée (Motion et CSS déjà là).
- En-tête de page : il défile avec la page comme aujourd'hui.

## Règles
**Barre d'onglets** (toutes les pages de l'app, < 1024 px) :
- Défilement vers le bas au-delà de 8 px cumulés → la barre sort par le bas façon Liquid Glass : glissé (`translate`) + fondu (`opacity`) + flou croissant (`filter: blur`, 6 px au plus, sur le verre ; jamais `backdrop-filter`), 300 ms `--ease-out-expo`, et l'inverse au retour.
- Remontée de 8 px cumulés → elle revient, **seulement si** `scrollY` < une hauteur d'écran (`innerHeight`). Plus bas, elle reste cachée.
- En haut (`scrollY` ≤ 0, rebond iOS compris) : toujours visible.
- Rebond élastique (iOS) : tout `scrollY` hors de `[0, scrollHeight − innerHeight]` est ignoré, et le premier retour dans les bornes ne compte pas comme une direction (la mesure repart de là). Aucune règle « bas de page = afficher » : la barre ne revient que sur une vraie remontée arrivée sous une hauteur d'écran du haut. Limite connue : sur une page de moins de deux écrans, le bas de page est aussi « sous une hauteur d'écran » ; une vraie remontée de 8 px y ramène la barre.
- Jamais cachée si la page ne défile pas (`scrollHeight` ≤ `innerHeight` + 1).
- Jamais cachée par un défilement sans geste (VoiceOver, Switch Control) : seul un défilement précédé de moins de 500 ms d'un `wheel`, `touchmove`, `pointerdown` ou d'une touche de défilement (flèches, Espace, PageUp/PageDown, Début/Fin) la cache. Limite : un lancer très court sur iPhone dont l'inertie dépasse 500 ms sans geste de départ suffisant ne la cache pas ; à vérifier à l'essai.
- Jamais cachée tant que le focus est dans la barre (elle deviendrait `inert` et le focus serait perdu : VoiceOver, Switch Control).
- Si se cacher raccourcit la page au point qu'elle ne défile plus (réserve de bas de liste des Courses), la barre ne se recache pas en boucle (pas de clignotement) : veto posé seulement quand le raccourcissement suit de près le moment où elle s'est cachée (600 ms), levé quand la hauteur de la page change, remis à zéro au changement de page.
- Jamais cachée (affichée de force) quand un champ texte a le focus (clavier), ou qu'une feuille, un dialogue, un menu ou la palette est ouvert. Cela neutralise aussi les sauts de `scrollY` dus au verrouillage du défilement des tiroirs.
- Cachée : `inert` et, la transition finie, `visibility: hidden` (ni Tab ni lecteur d'écran sur une barre invisible).
- `prefers-reduced-motion` : mêmes règles, simple fondu d'opacité de 120 ms, sans glissé ni flou.

**Courses `/lists/shopping` et page invitée `/l/<jeton>`** (< 1024 px) :
- Le champ collant est remplacé par un bouton rond 56 px, `bg-primary`, `shadow-fab`, icône panier avec « + » 24 px (distincte du « + » central ; jeton `fab` de DESIGN.md), en bas à droite à `--space-page` du bord, nom accessible « Ajouter un article ».
- Position : au-dessus de la barre d'onglets quand elle est visible ; il descend avec elle quand elle se cache (même transition) et reste visible, sauf pendant un glisser de rayon : il s'efface alors et devient inerte (il ne gêne pas le dépôt), et réapparaît à la fin ou à l'annulation du glisser, y compris si la liste est démontée en plein glisser. Page invitée : pas de barre, position basse fixe (`--tabbar-offset`).
- Tap → la saisie s'ouvre **et le clavier iOS s'ouvre dans le même geste** : focus synchrone sur un champ relais toujours monté, puis relais vers le vrai champ (même technique que `QuickAddProvider`, gotcha clavier iOS).
- Saisie ouverte : le même formulaire en verre qu'aujourd'hui (libellé, champ, « Ajouter »), plus un bouton « Fermer » en icône X, 44 px, séparé d'« Ajouter » ; posé au-dessus du clavier (`useKeyboardInset`) ; le bouton rond est masqué pendant ce temps.
- Ajout enchaîné inchangé : Entrée ajoute, vide le champ, garde le clavier ; échec → saisie gardée, message sous la ligne.
- Fermeture : « Fermer », Échap, ou focus qui quitte le formulaire alors que le champ est vide. Champ non vide : la saisie reste ouverte (rien de perdu). Fermeture → focus rendu au bouton rond.
- Dernier article jamais masqué : la liste réserve en bas la hauteur du bouton rond + sa marge, au plus juste, et celle de la barre d'onglets seulement tant que celle-ci est visible (la réserve suit l'état de la barre, côté app).
- La bulle « Article supprimé » se pose 12 px au-dessus du bouton rond, que la barre soit visible ou cachée (plus au-dessus du champ).

## Critères d'acceptation
- [ ] Page longue, mobile : défiler de 200 px vers le bas cache la barre ; remonter de 50 px (encore dans le premier écran) la rend.
- [ ] Page longue : descendre à 2 écrans, remonter de 200 px → la barre reste cachée ; revenir en haut → visible.
- [ ] Page courte (ne défile pas) : la barre ne se cache jamais.
- [ ] Champ texte focalisé, tiroir, dialogue, menu ou palette ouvert : la barre est visible et ne se cache pas en défilant.
- [ ] Barre cachée : `inert`, hors écran ; `prefers-reduced-motion` : fondu de 120 ms seulement, mêmes états ; l'essai de fluidité de l'animation (flou) sur iPhone reste à faire.
- [ ] Ordinateur : aucun changement (barre absente, champ collant des Courses présent).
- [ ] Courses mobile : aucun champ collant ; un bouton rond « Ajouter un article » en bas à droite, au-dessus de la barre d'onglets, qui descend avec elle.
- [ ] Tap sur le bouton : le champ a le focus dans le gestionnaire du tap (relais focalisé de façon synchrone, vérifié en test unitaire) ; essai iPhone : clavier ouvert du premier coup.
- [ ] Entrée ×3 avec trois libellés : trois articles ajoutés, champ vide et focalisé après chacun.
- [ ] « Fermer » ou Échap : saisie fermée, focus sur le bouton rond ; tap sur la liste champ vide : saisie fermée.
- [ ] Liste longue défilée tout en bas : le dernier article est entièrement visible au-dessus du bouton rond.
- [ ] Glisser un rayon : le bouton rond s'efface et est inerte pendant le glisser, revient au dépôt ou à l'annulation, et aussi si la liste est vidée (temps réel) en plein glisser.
- [ ] Défilement sans geste (simulé : scroll sans `wheel`/`touchmove`/`pointerdown`/touche) ou focus dans la barre : la barre ne se cache pas.
- [ ] Courses : barre cachée, la réserve de bas de liste se réduit ; barre visible, elle inclut la barre ; pas de clignotement de la barre sur une page courte à une réserve près.
- [ ] Veto levé hors Courses : suppression d'une tâche barre cachée, puis navigation vers une page plus haute : la barre se cache de nouveau au défilement.
- [ ] Bulle « Article supprimé » à 12 px au-dessus du bouton rond, barre cachée ou visible.
- [ ] « Fermer » : icône X, zone 44 px, nom accessible « Fermer ».
- [ ] Mêmes comportements sur `/l/<jeton>` (sans barre d'onglets).

## Scénarios utilisateur (joués par /qa)
1. **Barre d'onglets au défilement** — Antoine, sur iPhone (390 px), ouvre une liste de tâches longue, descend : la barre disparaît ; remonte un peu près du haut : elle revient ; descend loin puis remonte un peu : elle reste cachée ; revient tout en haut : visible. Variante mobile : oui.
2. **Page courte** — Antoine ouvre Réglages (ne défile pas) : la barre reste affichée. Variante mobile : oui.
3. **Ajout enchaîné aux Courses** — Antoine ouvre Courses, touche le « + » rond : clavier ouvert, saisit « lait » Entrée, « pain » Entrée, « œufs » Entrée, touche « Fermer » : trois articles, liste entière visible, bouton rond revenu. Variante mobile : oui (clavier jugé sur iPhone, preview).
4. **Dernier article** — Courses avec une liste plus haute que l'écran, défiler tout en bas : le dernier article n'est pas sous le bouton rond. Variante mobile : oui.
5. **Page invitée** — Un invité ouvre `/l/<jeton>`, touche le « + » rond, ajoute deux articles, ferme. Variante mobile : oui.

## Données et sécurité
- Tables touchées : aucune — nouvelles colonnes : aucune.
- RLS : inchangée. Actions serveur : celles d'ajout existantes, appelées comme aujourd'hui (aucune modification).
- Argent / paiement : non. Aucune tâche `[security]`.

## UI
- Écrans : coque mobile (`TabBar`, toutes les pages de `(app)`), `/lists/shopping`, `/l/[token]`. Maquette : aucune.
- DESIGN.md : jetons `fab`, `shadow-fab`, `glass`, `rounded-tile`, `--z-tabbar`, `--z-sticky`, `--ease-out-expo` ; § 5 « Barre d'onglets » et « Champ collant en verre », § 7 mouvement : à mettre à jour (comportement au défilement, bouton rond des Courses).
- Mouvement : transition CSS sur `translate` (élément non animé par Motion ni GSAP), coupée par le filet `prefers-reduced-motion` de `globals.css`.

## Questions ouvertes
- [x] Deux « + » bleus visibles en même temps sur les Courses (le central de la barre = ajout rapide de tâche, le rond = article). Avis : garder les deux, le rond est en bas à droite et propre à la liste ; à juger sur iPhone. Alternative : sur les Courses, le « + » central ouvre la saisie d'article et pas de bouton rond — à trancher avant la tâche 4.
  → **Décision d'Antoine** : garder les deux « + » ; le bouton rond se distingue du « + » central (icône panier avec +, nom accessible « Ajouter un article ») ; on tranche à l'essai iPhone.
- [x] Ordinateur : champ collant conservé (avis), ou bouton rond partout ? — avant la tâche 4.
  → **Décision d'Antoine** : champ collant conservé sur ordinateur.
- [x] Seuils : 8 px d'hystérésis, retour « à moins d'un écran du haut ». À ajuster à l'essai iPhone.
  → **Décision d'Antoine** : on ajuste à l'essai.
- [ ] Essai iPhone : lancer très court (inertie > 500 ms sans geste suffisant) : la barre se cache-t-elle ? Et les deux « + » bleus (central de la barre, rond des Courses) : déjà décidé de garder les deux, à confirmer à l'essai.
