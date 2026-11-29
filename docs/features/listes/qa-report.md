# QA — Listes (PR B : partage par lien et temps réel)

**Créé le** : 2026-11-29 · Spec : `spec.md` · Plan : `plan.md` · Gestes : `docs/runbooks/partage-liste.md`

## Où se jouent les essais de la page invitée
Décision d'Antoine (2026-11-29) : **pas sur la preview**, protégée par la connexion Vercel (un invité sans compte n'y accède pas). Les essais (QR, ajout, cochage, régénérer/révoquer, synchro) se font **en production, juste après la fusion de la PR B**, dans cet ordre :
1. Fusion de la PR B, migration et déploiement de production verts.
2. Workflow « Poser le mot de passe app_guest » vert (mot de passe, `DATABASE_GUEST_URL`, redéploiement).
3. Pare-feu `/l/*` : pas de limite de débit pour l'instant (Hobby, une seule règle, prise par `limite-connexion` ; BRAIN-26 : deux règles au passage en Pro). Rien à poser.
4. Essais en production, avec un lien créé pour l'occasion.

**Repli** : révoquer le lien (feuille Partager) ; si elle est inutilisable, retirer `DATABASE_GUEST_URL` de Vercel Production et redéployer (détail : runbook).

## Déjà prouvé avant la fusion
- CI verte sur la PR (tests de base sur branche éphémère, migrations 0012 à 0015).
- e2e sur `dev` (local, `pnpm dev:guest-password`) : page invitée, ajout, cochage, options interdites, régénérer/révoquer, 404 d'un lien inconnu, en-têtes ; desktop et mobile.
- Synchro : le package `ably` 2.30.0 était refusé par un compte MAU (code 40168) ; passage à `@ably/pubsub-device` / `@ably/pubsub-server` 3.1.0 (ADR-011), e2e de synchro (instantanée, réseau coupé, ancien lien après régénération) verts sur desktop et mobile avec la clé de dev. À revoir en production.

## À jouer en production (non joué)
Liste dans `docs/runbooks/partage-liste.md`, section « Essais iPhone d'Antoine, en production » ; `/qa listes` (scénarios 4 à 7) se joue au même moment.
