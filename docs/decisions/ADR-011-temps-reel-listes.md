# ADR-011 — Synchro instantanée de la liste de courses : Ably en « signal », la donnée passe par nos chemins sécurisés

**Date** : 2026-11-28 · **Statut** : accepté par Antoine le 2026-11-28 (avec la spec `listes`) · **Contexte** : BRAIN-9, décision d'Antoine du 2026-11-27 (synchro instantanée dans les deux sens, invité ↔ app)

## Contexte
La liste de courses partagée par lien doit se mettre à jour des deux côtés sans recharger. C'est la première brique temps réel du projet.
Contraintes :
- Next.js sur Vercel (fonctions à durée limitée, pas de processus long) et Neon (ADR-001, ADR-005).
- Double verrou RLS (ADR-002) : toutes les tables métier ont la RLS. L'invité n'a ni compte ni session.
- Un invité ne peut recevoir que ce qui concerne sa liste, et perd l'accès quand le lien est révoqué.
- Formules gratuites (Neon, Vercel Hobby), pas de dépendance sans justification.

## Options comparées

| | A. Neon Realtime | B. Service managé (Ably) | C. SSE maison + Postgres `LISTEN/NOTIFY` |
| --- | --- | --- | --- |
| Coût | gratuit pendant la bêta, puis facturation à venir (non annoncée) | gratuit : palier vérifié par Antoine le 2026-11-28, 6 M messages/mois, 200 connexions et 200 canaux simultanés, bridé et non coupé au-delà | gratuit, mais une fonction Vercel et une connexion base tenues ouvertes par abonné |
| Sécurité du canal invité | requête scellée (60 s, renouvelée) : bon modèle, **mais refuse toute table avec RLS** (`upstream_rejected`) | jeton émis par notre serveur, droit « s'abonner » sur **un seul canal**, durée courte, vérifié par le fournisseur | tout est à écrire et à tenir : authentification de chaque flux, nettoyage à la révocation |
| Simplicité | pas de fournisseur de plus, mais : bêta (protocole « pas encore stable »), Postgres 18 requis (OK ici), activation = **`wal_level = logical` permanent et redémarrage de tous les calculs du projet, toutes branches** (production comprise) | un SDK, un compte, deux variables d'environnement, CSP à ouvrir | `LISTEN` ne passe pas par le pooler de Neon et empêche la mise en veille de la base ; durée maximale des fonctions Vercel ⇒ reconnexions permanentes |
| Verdict | écartée pour l'instant | **retenue** | écartée |

Pourquoi A est écartée malgré son charme (pas de fournisseur, gratuite, même région `aws-eu-central-1`, Postgres 18 déjà en place) :
1. Elle ne lit pas les tables à RLS. Pour la contourner il faudrait une table sans RLS réservée au temps réel, donc une exception à ADR-002 (« RLS dans la même migration que la table »).
2. L'activation redémarre la production et change `wal_level` de façon irréversible, pour une fonctionnalité en bêta sans garantie de protocole ni de prix.
3. Le gain est faible : nous n'avons besoin que d'un signal (« la liste a changé »), pas d'un moteur de synchronisation de requêtes.
À rouvrir à la disponibilité générale si elle gère la RLS : le signal étant un simple message, le changement de transport tient dans un seul module.

Pourquoi B plutôt que C : C coûte plus de code sensible (cycle de vie des connexions sur Vercel) que B ne coûte de dépendance, et reste moins sûre.

Ably plutôt que Pusher : le **jeton à capacités** (`subscribe` seul, sur un seul canal, durée courte) fait imposer par le fournisseur la règle « l'invité ne s'abonne qu'au canal de sa liste ». Chez Pusher, c'est notre point d'authentification qui l'impose seul. Palier gratuit d'Ably : 6 M messages/mois, 200 connexions et 200 canaux simultanés, bridé et non coupé au-delà (vérifié par Antoine le 2026-11-28). Marge : une liste de courses à deux personnes produit quelques dizaines de messages par sortie.

## Décision
1. **Le temps réel ne transporte aucune donnée métier.** Message = `{ rev }` (numéro de version de la liste). À la réception, le client relit la liste par le chemin normal (Server Action : session pour Antoine, fonctions invité pour l'invité). Une fuite ou une erreur du canal ne révèle donc rien d'autre que « quelque chose a changé ».
2. **Publication par le serveur seulement**, après chaque écriture de liste (app comme invité). Échec de publication : sans effet sur l'écriture ; le rattrapage compense.
3. **Canal** `<env>:shopping:<channel_id>`, où `<env>` vaut `prod`, `preview` ou `dev`, dérivé côté serveur de `VERCEL_ENV` (jamais du client) : deux applications Ably, une pour la production, une pour les previews et le local, et un jeton émis hors production ne couvre jamais un canal `prod:`. `channel_id` est `channel_id` est un uuid aléatoire propre à la liste (colonne dédiée, différent de l'id de la liste, jamais le jeton du lien). Régénérer ou révoquer le lien en génère un nouveau.
4. **Jetons Ably** émis par une Server Action : propriétaire (session valide) ou invité (jeton de lien valide, non révoqué). Capacité : `subscribe` sur ce canal préfixé uniquement. Durée 10 minutes, renouvelée par le client tant que l'accès existe : un invité révoqué perd le signal au plus tard à l'expiration, sans jamais avoir eu de donnée.
5. **Rattrapage obligatoire** : relecture complète à l'ouverture, à la reconnexion du canal, au retour au premier plan (`visibilitychange`) et au retour du réseau (`online`). Aucun état n'est reconstruit à partir des seuls messages.
6. **Chargement différé** : le SDK n'entre pas dans le bundle initial (même contrainte que Sentry, `docs/runbooks/sentry.md`, verrou `tests/build/initial-bundle.test.ts`).
7. **Secrets** : une clé Ably par application, en variable d'environnement serveur (Production seulement pour l'application de production ; Preview et `.env` local pour l'autre), jamais exposée au navigateur. Avec l'infra existante (ADR-010), la pose pour les previews passe par `scripts/ci/vercel-preview-env.mjs`.
8. **CSP** : `connect-src` reçoit les origines Ably (HTTPS et WebSocket), rien d'autre (`src/lib/security-headers.ts`).
   - Amendement du 2026-12-02 (spec `docs/features/listes-navigation/`, refs BRAIN-100) : les origines Ably s'appliquent à toute la section `/lists/*`, avec `img-src https:` et `Referrer-Policy: same-origin`, une seule CSP pour Courses, Wishlist et Bucket. Raison : la CSP est posée par document, une navigation côté client la garde ; avec une CSP par page, passer d'une liste à l'autre sans rechargement coupait le temps réel ou les images (bug : temps réel des Courses bloqué en arrivant par l'onglet ou la tuile). Garde-fou : le proxy pose la section de la requête (`lists` ou `default`) dans un en-tête interne toujours écrasé, le layout l'écrit sur `<html data-csp-section>`, `CspSectionGuard` recharge la page quand la section du chemin diffère de celle du document, dans les deux sens ; jamais d'élargissement côté client. Risque accepté : `img-src https:` et Ably valent pour toute la section. `connect-src` reste le seul endroit où Ably est ouvert ; pas de `script-src` élargi. La page invitée `/l/*` est intacte : CSP stricte, en-têtes invités, aucun marqueur ni garde-fou.

## Alternatives écartées
- Interrogation périodique (polling) : contraire à la décision d'Antoine (instantané), et coûteuse en requêtes.
- Neon Realtime et SSE maison : voir tableau.
- Messages portant les articles : la donnée passerait par un tiers et contournerait nos deux verrous.

## Conséquences
- Un compte et une clé chez Ably : Antoine les crée avant la PR « partage et temps réel » (le plan l'indique en tête de ce bloc).
- Nouvelles dépendances : `@ably/pubsub-device` (navigateur, chargement différé) et `@ably/pubsub-server` (serveur, usage limité au test de signature), toutes deux en 3.1.0 (publiées le 2026-11-11, plus de 14 jours, aucune exclusion de `minimumReleaseAge`). Elles remplacent `ably` 2.30.0.
- ADR-002, dernière puce des conséquences, corrigée : le lien de partage n'ouvre **pas** une policy dédiée mais passe par un rôle sans accès aux tables et des fonctions `SECURITY DEFINER` (spec `listes`, § Partage sans compte).
- Risque résiduel accepté (précisé le 2026-11-29) : un invité révoqué ne reçoit que le signal de révocation, publié sur l'ancien canal avant sa rotation. Le canal tourne à la révocation : aucun signal ultérieur ne lui parvient, même pendant les 10 minutes de son jeton. Aucun contenu dans aucun cas.
- Précision d'implémentation (2026-11-29) : le SDK Ably ne sert que le navigateur (chargement différé). Côté serveur, pas de SDK : publication par l'API REST, jeton d'abonnement signé à la main, vérifié par un test contre le SDK. Raison : aucune dépendance Node chargée par les fonctions Vercel.
- Changement de paquets (2026-11-29) : Ably est passé au modèle MAU en novembre 2026 ; le paquet `ably` 2.30.0 est refusé par un compte MAU (erreur 40168). Les paquets 3.x déclarent le côté : `@ably/pubsub-device` pour le navigateur, `@ably/pubsub-server` pour le serveur. Conséquences, toutes vérifiées sur la clé de dev : (1) un client « appareil » doit porter un clientId, le jeton d'abonnement en porte donc un, pseudonyme et stable (`owner-` ou `guest-` + 16 hex d'un HMAC du canal : une liste et un rôle = un seul MAU, aucune donnée personnelle) ; capacité, durée (10 minutes), canal unique, signal `{ rev }` seul et chargement différé du SDK sont inchangés ; (2) la publication REST par clé exige l'en-tête `ably-agent: ably-pubsub-server`, sinon 401 (40161) ; elle reste un `fetch`, sans SDK côté serveur ; (3) les hôtes de la CSP sont les mêmes qu'en 2.30.0. Point ouvert : la limite de connexions simultanées par clientId n'est pas documentée ; plusieurs invités d'un même lien, ou un propriétaire sur plusieurs appareils, partagent un clientId.
Rotation de la clé Ably : le clientId est dérivé du secret de la clé, tous les clientId changent à la rotation (pic de MAU ponctuel, accepté). `@ably/pubsub-server` est en devDependencies ; `tests/lint/ably-imports.test.ts` interdit tout SDK Ably côté serveur et limite `@ably/pubsub-device` à `ably-connection.ts`.
