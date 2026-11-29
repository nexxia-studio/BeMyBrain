# Partage de liste (lien invité) : gestes après fusion, pare-feu, essais

**Créé le** : 2026-11-29 · **Feature** : `docs/features/listes/plan.md` (PR B, tâches 18 à 35) · Aucune valeur de secret n'est écrite ici.

## Geste post-fusion (production)
1. Fusionner la PR B ; attendre « Migration production (job) » vert (crée `app_guest` sans mot de passe).
2. Neon → branche `production` → Roles → `app_guest` → Reset password (pas l'éditeur SQL : il garde l'historique des requêtes). Copier le mot de passe vers 1Password. Si la console refuse (rôle « no_login » : l'API Neon répond 422 à un rôle créé sans mot de passe, comme en CI), ne pas contourner par l'éditeur SQL sans en parler : prévenir, un geste par la CI est à prévoir. À tester d'abord sur `dev`.
3. Construire l'URL : celle d'`app_backend` avec le rôle `app_guest`, même hôte et même base, mot de passe encodé. La ranger dans 1Password.
4. Vercel → Settings → Environment Variables → `DATABASE_GUEST_URL` : Production seulement, Sensitive. Jamais `vercel env pull`.
5. Redéployer après la pose (« Re-run failed jobs » ne suffit pas : la variable est lue au démarrage).
6. Tant que la variable manque : seule la page invitée renvoie sa page d'erreur neutre ; le reste de l'app tourne (testé).

Déjà posées (tâche 18) : `ABLY_API_KEY` (une par environnement) et `SHARE_TOKEN_KEY` (Production seulement). Previews et branches `ci/` : rien à faire, la CI pose le mot de passe (tâche 22).

## Geste de développement (local, base `dev`)
- Neon → branche `dev` → Roles → `app_guest` → Reset password.
- Construire l'URL comme ci-dessus, la mettre dans `.env` sous `DATABASE_GUEST_URL`, sans l'afficher.

## Pare-feu Vercel sur `/l/*` (à régler au tableau de bord)
- Deux règles de limite de débit, par IP, condition « Path **commence par** `/l/` » (l'opérateur « égal » avec `/l/*` ne correspond à aucune URL réelle : aucune limite ne s'appliquerait) :
  - `limite-invite-lecture` : Method = GET, 60 requêtes par minute. Chaque GET lit la liste via `app_guest` : sans limite, un robot garde la base Neon éveillée et sature le pool (coût de calcul, pas de fuite : le jeton fait 256 bits).
  - `limite-invite-ecriture` : Method = POST, 10 requêtes par minute (les ajouts et cochages passent en Server Action POST sur la même URL).
- Formule gratuite : réponse 403 (Deny), pas 429.
- Test après chaque changement : 60 GET de `/l/<jeton inconnu>` passent et le 61ᵉ est refusé en 403 ; 10 POST passent et le 11ᵉ est refusé en 403.

## Essais iPhone d'Antoine (à faire, non joués)
1. Partage depuis la feuille « Partager » : copier, feuille native « Envoyer le lien » (fermeture sans erreur).
2. Scan du QR avec l'appareil photo d'un autre téléphone : ouvre `/l/<jeton>`.
3. Page invitée sans compte : ajout enchaîné (clavier ouvert, pas de zoom, pas de saut), cochage.
4. Synchro entre deux téléphones : ajout d'Antoine visible chez l'invité en moins de 2 s, et inversement ; pastille « invité ».
5. Verrouiller puis revenir (arrière-plan) : relecture ; mode avion puis retour.
6. Régénérer ou révoquer : l'ancien lien affiche « lien invalide », identique à un lien inconnu.
7. Feuille Partager à 390 px en PWA plein écran (tiroir bas, zones ≥ 44 px).
8. Pastille « invité » avec un libellé long.
9. Réseau mobile lent (WebSocket > 4 s) : pas de boucle de déconnexion.
