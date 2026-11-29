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
- Défilement vers le bas au-delà de 8 px cumulés → la barre sort par le bas (`translate`, 250 ms `--ease-out-expo`).
- Remontée de 8 px cumulés → elle revient, **seulement si** `scrollY` < une hauteur d'écran (`innerHeight`). Plus bas, elle reste cachée.
- En haut (`scrollY` ≤ 0, rebond iOS compris) : toujours visible.
- Jamais cachée si la page ne défile pas (`scrollHeight` ≤ `innerHeight` + 1).
- Jamais cachée (affichée de force) quand un champ texte a le focus (clavier), ou qu'une feuille, un dialogue, un menu ou la palette est ouvert. Cela neutralise aussi les sauts de `scrollY` dus au verrouillage du défilement des tiroirs.
- Cachée : `inert` (ni Tab ni lecteur d'écran sur une barre hors écran).
- `prefers-reduced-motion` : mêmes règles, sans transition.

**Courses `/lists/shopping` et page invitée `/l/<jeton>`** (< 1024 px) :
- Le champ collant est remplacé par un bouton rond 56 px, `bg-primary`, `shadow-fab`, icône panier avec « + » 24 px (distincte du « + » central ; jeton `fab` de DESIGN.md), en bas à droite à `--space-page` du bord, nom accessible « Ajouter un article ».
- Position : au-dessus de la barre d'onglets quand elle est visible ; il descend avec elle quand elle se cache (même transition) et reste toujours visible. Page invitée : pas de barre, position basse fixe (`--tabbar-offset`).
- Tap → la saisie s'ouvre **et le clavier iOS s'ouvre dans le même geste** : focus synchrone sur un champ relais toujours monté, puis relais vers le vrai champ (même technique que `QuickAddProvider`, gotcha clavier iOS).
- Saisie ouverte : le même formulaire en verre qu'aujourd'hui (libellé, champ, « Ajouter »), plus un bouton « Fermer » 44 px ; posé au-dessus du clavier (`useKeyboardInset`) ; le bouton rond est masqué pendant ce temps.
- Ajout enchaîné inchangé : Entrée ajoute, vide le champ, garde le clavier ; échec → saisie gardée, message sous la ligne.
- Fermeture : « Fermer », Échap, ou focus qui quitte le formulaire alors que le champ est vide. Champ non vide : la saisie reste ouverte (rien de perdu). Fermeture → focus rendu au bouton rond.
- Dernier article jamais masqué : la liste réserve en bas la hauteur du bouton rond + sa marge (et celle de la barre d'onglets côté app).
- La bulle « Article supprimé » se pose au-dessus du bouton rond (plus au-dessus du champ).

## Critères d'acceptation
- [ ] Page longue, mobile : défiler de 200 px vers le bas cache la barre ; remonter de 50 px (encore dans le premier écran) la rend.
- [ ] Page longue : descendre à 2 écrans, remonter de 200 px → la barre reste cachée ; revenir en haut → visible.
- [ ] Page courte (ne défile pas) : la barre ne se cache jamais.
- [ ] Champ texte focalisé, tiroir, dialogue, menu ou palette ouvert : la barre est visible et ne se cache pas en défilant.
- [ ] Barre cachée : `inert`, hors écran ; `prefers-reduced-motion` : aucune transition, mêmes états.
- [ ] Ordinateur : aucun changement (barre absente, champ collant des Courses présent).
- [ ] Courses mobile : aucun champ collant ; un bouton rond « Ajouter un article » en bas à droite, au-dessus de la barre d'onglets, qui descend avec elle.
- [ ] Tap sur le bouton : le champ a le focus dans le gestionnaire du tap (relais focalisé de façon synchrone, vérifié en test unitaire) ; essai iPhone : clavier ouvert du premier coup.
- [ ] Entrée ×3 avec trois libellés : trois articles ajoutés, champ vide et focalisé après chacun.
- [ ] « Fermer » ou Échap : saisie fermée, focus sur le bouton rond ; tap sur la liste champ vide : saisie fermée.
- [ ] Liste longue défilée tout en bas : le dernier article est entièrement visible au-dessus du bouton rond.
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
