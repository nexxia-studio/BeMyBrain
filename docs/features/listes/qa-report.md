## QA — listes — 2026-11-30

Cible : build de production sur localhost:3100 (branche `fix/listes-e2e`, base `dev`), compte e2e. Playwright (Chromium headless, scripts hors dépôt, `playwright-cli` absent). Mobile = 390×844 tactile émulé ; ordinateur = 1280×900. Invité = contexte vierge sans cookie. Captures : `qa-screenshots/listes-*.png` (gitignoré).

| # | Scénario | Résultat | Preuve |
|---|---|---|---|
| 1 | Courses (mobile) | PASS (clavier iOS réel non joué) | Saisie de 4 articles avec Entrée : le focus reste dans le champ à chaque fois. Rangés seuls : lait et 2 yaourts en Crèmerie, déo en Hygiène, « truc inconnu » en Divers. 3 cochés : barrés, sous les non cochés de leur rayon. « Vider les cochés (3) » : confirmation puis suppression. `1-liste`, `1-coches`, `1-confirm` |
| 2 | Corriger un classement | PASS | Menu → Changer de rayon → Épicerie salée ; supprimé puis retapé : atterrit en Épicerie salée. `2-menu-rayon` |
| 3 | Ordre du magasin | PASS (mobile et ordinateur) | Surgelés descendu en bas puis remonté en tête, ordre gardé après rechargement. Clavier sur ordinateur, glisser souris sur 390 px. `3-ordre`, `3-ordre-mobile2` |
| 4 | Partager et compléter | PASS, partage natif seulement avec API simulée | Feuille : lien, QR, Copier (« Lien copié »). Invité sans compte voit la liste, ajoute « pain » et coche « lait » : propriétaire les voit sans recharger, pastille « invité » sur pain. Propriétaire coche « beurre » : invité le voit coché en ~1 s. Feuille rouverte dans une session neuve : même lien, même QR (empreinte identique). Bouton « Envoyer le lien » absent en Chromium headless ; avec `navigator.share` simulé il apparaît et reçoit l'URL. Non joués : « le lendemain » réel, QR scanné. |
| 5 | Limites de l'invité | PASS | Seul bouton : « Ajouter un article ». Aucun menu, Renommer, Supprimer ni Vider, 0 lien, pas de nav. `/lists/shopping` sans session renvoie vers `/login`. |
| 6 | Régénérer et révoquer | PASS | Confirmation, nouveau lien différent. Ancien lien : « Ce lien n'est plus valide ». Nouveau lien : liste visible. Ancien invité (page ouverte) ne reçoit pas l'article ajouté ensuite. Révoquer : confirmation, le nouveau lien meurt, la feuille ne propose plus que « Créer un lien ». Variante preview (sans `SHARE_TOKEN_KEY`) : non jouable (le serveur réaffiche le lien, la clé est posée). |
| 7 | Réseau coupé | PASS en mode hors ligne émulé (avion réel non joué) | Invité hors ligne (`setOffline`), 3 articles ajoutés côté propriétaire, absents chez l'invité. Retour réseau : les 3 apparaissent en ~1 s sans action. |
| 8 | Wishlist avec lien (mobile) | PASS | Lien collé : titre et image apparaissent. Prix 49,90, priorité Haute, Tech : carte « 49,90 € · Tech · Haute » avec image. Variante `https://localhost:3000` : souhait créé sans image, aucun message bloquant. `8-apercu2`, `8-liste` |
| 9 | Catégories | PASS | « Jardin » créée, Tech renommée Électronique (propagée à la liste), souhait classé Jardin, suppression : « 1 envie passera en « Autre » », le souhait repasse en Autre. `9-manager`, `9-suppr-confirm` |
| 10 | Bucket List (mobile) | PASS | « Voir les aurores boréales », Voyages, 30 nov. 2028, cochée : passe dans « Faits » (2 envies réalisées), gardé après rechargement. `10-ajoute`, `10-faits-ouvert` |
| 11 | Langue | PASS avec un écart | Anglais : rayons (« Frozen », « Savory pantry »…), catégories de base, boutons, feuille Partager traduits. Invité (navigateur en-US) : rayons et boutons en anglais. Écart : voir ci-dessous. `11-shopping-en`, `11-wishlist-en` |
| 12 | Côté Pro | PASS (mobile et ordinateur) | Pro : lien « Listes » absent, tuile Courses absente, `/lists/shopping` renvoie vers `/dashboard`. Retour en Privé : les deux reviennent. `12-prive-*`, `12-pro-*` |

Console et réseau : aucune erreur console ni réponse 4xx/5xx sur les pages jouées (courses, wishlist, bucket, partage, tableau de bord).

### Échecs détaillés
Aucun scénario en échec.

### Hors spec mais observé
- Page invitée en anglais : le titre reste « Courses » alors que le propriétaire voit « Groceries ». C'est le nom de la liste stocké en base (« Courses »), non traduit. Mineur, à trancher.
- La page invitée embarque tout le catalogue de textes de l'application dans sa charge (Wishlist, Réglages, Révoquer, etc.). Ce sont des libellés d'interface, aucune donnée du propriétaire (pas d'e-mail ; seuls les identifiants des articles y figurent), rien n'est affiché. Fuite de libellés seulement.
- Priorité « Moyenne » tronquée en « Moye… » dans le formulaire Wishlist à 390 px (cf. `8-apercu`).
- Collage dans le champ « Lien du produit » : l'aperçu part au collage, pas à la saisie ou au `fill` (voulu, à savoir pour les tests). Un `Ctrl+V` n'a rien collé sous macOS : `Meta+V` pour automatiser.
- Un article supprimé puis la page fermée avant la fin des 5 s d'« Annuler » n'est pas supprimé (vu : « truc inconnu » en double). Probablement attendu ; à confirmer.
- Le compte e2e contenait déjà des restes d'anciens e2e (« QA invité L8 », « Lait mx… », « Sel mx… » ×3, « Casque mx… », « Aurores mx… » ×2). Ils n'ont pas été touchés.

### Non joué
Iphone réel (clavier qui reste ouvert, partage natif réel, glisser tactile réel), mode avion réel, QR scanné, scénario 6 variante preview, session expirée, double soumission, retour arrière.

### Nettoyage
Articles, souhaits, éléments de bucket créés : supprimés. Catégorie « Jardin » supprimée, « Tech » remise à son nom, côté Privé rétabli, langue remise en français, lien de partage révoqué (la feuille ne propose plus que « Créer un lien »). Restes volontaires : ordre des rayons avec Surgelés en tête (déjà ainsi au départ) ; l'apprentissage « truc inconnu » vers Épicerie salée reste mémorisé en base `dev`.
