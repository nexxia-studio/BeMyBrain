# Partage de liste (lien invité) : gestes après fusion, pare-feu, essais

**Créé le** : 2026-11-29 · **Feature** : `docs/features/listes/plan.md` (PR B, tâches 18 à 35) · Aucune valeur de secret n'est écrite ici.

## Ordre des étapes post-fusion (décision d'Antoine, 2026-11-29)
Les essais de la page invitée ne se font PAS sur la preview (protégée par la connexion Vercel : un invité n'y accède pas). Ils se font en production, juste après la fusion de la PR B, dans cet ordre :
1. Fusionner la PR B ; « Migration production (job) » vert, déploiement de production fait.
2. Workflow « Poser le mot de passe app_guest » (détail ci-dessous), vert jusqu'au redéploiement.
3. Pare-feu Vercel `/l/*` : **pas de limite de débit pour l'instant** (décision d'Antoine, 2026-11-29 ; offre Hobby, une seule règle par projet, déjà prise par `limite-connexion`). Rien à poser ni à tester ; protections en place : plafonds en base, jeton 256 bits, révocation, DDoS Vercel. Les deux règles ci-dessous se posent au passage en Pro, avant la commercialisation (BRAIN-26). La page invitée reste publique : pas d'essai avant les étapes 1 et 2.
4. Essais en production (liste plus bas : QR, ajout, cochage, régénérer/révoquer, synchro), avec un lien créé pour l'occasion.
5. Repli : au moindre doute (page invitée qui répond mal, trafic anormal sur `/l/*`, comportement inattendu), révoquer le lien depuis la feuille Partager (« Révoquer le lien ») : `/l/<jeton>` répond alors « lien invalide », identique à un lien inconnu, et la page n'expose plus rien. Si la feuille est inutilisable, retirer `DATABASE_GUEST_URL` de Vercel Production et redéployer : la page invitée affiche sa page d'erreur neutre, le reste de l'app tourne.

## Geste post-fusion (production) : un workflow, aucun geste manuel
1. Fusionner la PR B ; attendre « Migration production (job) » vert (crée `app_guest` sans mot de passe) et le déploiement de production.
2. GitHub → Actions → « Poser le mot de passe app_guest » → Run workflow, branche `main`. Il tourne dans l'environnement `production` (approbation éventuelle).
3. Il génère un mot de passe aléatoire (jamais écrit ni affiché : `::add-mask::` d'abord), le pose par `ALTER ROLE app_guest WITH LOGIN PASSWORD` (SQL sur HTTP avec l'URL propriétaire), construit `DATABASE_GUEST_URL` sur le modèle d'`app_backend` (même hôte et même base), la pose dans Vercel (Production seulement, Sensitive) avec `VERCEL_PRODUCTION_TOKEN`, puis redéploie la production (même script que la CI).
4. Vérifier : « Redéployer la production » vert, puis ouvrir un lien invité de production.
5. Relançable : chaque passage change le mot de passe ; la page invitée affiche sa page d'erreur neutre jusqu'à la fin du redéploiement, le reste de l'app tourne. Le mot de passe n'est stocké nulle part ailleurs que dans Vercel : pas de copie dans 1Password.
6. Tant que le workflow n'a pas tourné : seule la page invitée renvoie sa page d'erreur neutre (testé).

Fait : run « Poser le mot de passe app_guest » sur `main`, vert le 2026-11-29 à 19:48Z, après la fusion de #21 (19:41Z). Essais iPhone : voir plus bas ; aucun compte rendu d'essai en production dans `docs/` à ce jour.

Pourquoi en clair : Neon refuse un mot de passe déjà haché en SCRAM (HTTP 400, « Neon only supports being given plaintext passwords », essayé sur `dev` le 2026-11-29). Il part donc en TLS vers Neon, qui le hache. La console « Reset password » n'est pas utilisée : un rôle créé en SQL est `no_login` pour Neon, qui refuse (422).

Déjà posées (tâche 18) : `ABLY_API_KEY` (une par environnement) et `SHARE_TOKEN_KEY` (Production seulement). Previews et branches `ci/` : rien à faire, la CI pose le mot de passe (tâche 22).

## Geste de développement (local, base `dev`)
- `pnpm db:migrate` (rôle `app_guest` et fonctions `guest.*`, 0013 à 0015), puis `pnpm dev:guest-password` : même mécanisme, écrit `DATABASE_GUEST_URL` dans `.env`, n'affiche rien. `--target test` (branche `test`, écrit `DATABASE_TEST_GUEST_URL`, commit `4034c5d`) : mêmes garde-fous. Il refuse la production, GitHub Actions et Vercel, et exige que `DATABASE_AUTHENTICATED_URL` vise le même endpoint que l'URL de la cible. Rejouable.
- Fait le 2026-11-29 : 0015 appliquée sur `dev` ; `dev:guest-password` posé sur `dev` ; `--target test` posé sur `test` (branche `test` à niveau, 16 migrations).

## Pare-feu Vercel sur `/l/*` (à poser au passage en Pro, BRAIN-26 ; pas posé aujourd'hui)
Limite Hobby : une seule règle de limite de débit par projet, prise par `limite-connexion`. Les deux règles suivantes attendent l'offre Pro.
- Deux règles de limite de débit, par IP, condition « Path **commence par** `/l/` » (l'opérateur « égal » avec `/l/*` ne correspond à aucune URL réelle : aucune limite ne s'appliquerait) :
  - `limite-invite-lecture` : Method = GET, 60 requêtes par minute. Chaque GET lit la liste via `app_guest` : sans limite, un robot garde la base Neon éveillée et sature le pool (coût de calcul, pas de fuite : le jeton fait 256 bits).
  - `limite-invite-ecriture` : Method = POST, 10 requêtes par minute (les ajouts et cochages passent en Server Action POST sur la même URL).
- Formule gratuite : réponse 403 (Deny), pas 429.
- Test après chaque changement : 60 GET de `/l/<jeton inconnu>` passent et le 61ᵉ est refusé en 403 ; 10 POST passent et le 11ᵉ est refusé en 403.

## Essais iPhone d'Antoine, en production (à faire après les étapes 1 à 3, non joués)
Synchro (4 et 9) : Ably 3.x (`@ably/pubsub-device`, ADR-011), les e2e de synchro sont verts sur la clé de dev ; reste à la voir en production (clé de production, compte MAU).
1. Partage depuis la feuille « Partager » : copier, feuille native « Envoyer le lien » (fermeture sans erreur).
2. Scan du QR avec l'appareil photo d'un autre téléphone : ouvre `/l/<jeton>`.
3. Page invitée sans compte : ajout enchaîné (clavier ouvert, pas de zoom, pas de saut), cochage.
4. Synchro entre deux téléphones : ajout d'Antoine visible chez l'invité en moins de 2 s, et inversement ; pastille « invité ».
5. Verrouiller puis revenir (arrière-plan) : relecture ; mode avion puis retour.
6. Régénérer ou révoquer : l'ancien lien affiche « lien invalide », identique à un lien inconnu.
7. Feuille Partager à 390 px en PWA plein écran (tiroir bas, zones ≥ 44 px).
8. Pastille « invité » avec un libellé long.
9. Réseau mobile lent (WebSocket > 4 s) : pas de boucle de déconnexion.
