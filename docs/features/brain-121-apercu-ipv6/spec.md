# Spec — BRAIN-121 : l'aperçu en IPv6 ne fait plus planter le serveur

**Créée le** : 2026-12-08 · **Statut** : validée (choix de nuit notés plus bas) · **Plan** : `plan.md`

## Objectif
Un lien collé dans la Wishlist ne doit jamais arrêter la fonction serveur, quel que soit le site, et le souhait doit pouvoir être ajouté même quand l'aperçu échoue.

## Diagnostic (établi le 2026-12-08, reproduit en local)
- **Plantage** : la fonction `lookup` passée à `https.request` (`fetchOnce`, `src/modules/wishlist/link-preview.ts`) appelait son callback de façon synchrone. Quand `connect()` échoue aussitôt (EADDRNOTAVAIL : la fonction Vercel n'a pas de source IPv6), Node détruit la socket et émet l'erreur au tick suivant, AVANT que `ClientRequest` n'ait posé son écouteur sur la socket (posé lui aussi au tick suivant, mais plus tard). Erreur sans écouteur → `uncaughtException` → la fonction s'arrête (exit 129). Reproduit avec une adresse qui échoue au `connect()` (EAFNOSUPPORT) : callback synchrone → exception non rattrapée, pile `emitLookup` / `internalConnect` ; callback différé (`process.nextTick`) → erreur reçue par `req.on("error")`.
- **IPv6 d'abord** : la résolution garde l'ordre du DNS (`verbatim: true`) ; Akamai donne ses AAAA en tête. `fetchHop` sait déjà passer à l'adresse suivante, mais le plantage survenait avant.
- **`invalid_params` à l'ajout** : titre laissé vide (il devait venir de l'aperçu), aperçu en échec → titre `""` → `wishlist.addItem` refuse. Conforme à la conception d'alors (« sans titre ni aperçu de titre, refus »), changé ici.

## Hors périmètre
- Sites qui bloquent les serveurs (Amazon, fnac : BRAIN-105) : limite assumée, inchangée.
- Activer l'IPv6 sortante sur Vercel, ou Happy Eyeballs de Node (`autoSelectFamily`) : la boucle `fetchHop` reste la seule à parcourir les adresses.
- Pré-remplir le titre côté formulaire avec le nom du site : seul l'ajout côté serveur le fait.
- Modification d'un souhait (`updateWishlistItem`) : le titre y est toujours fourni.

## Critères d'acceptation
- [ ] Hôte qui n'a que des adresses IPv6 et dont la connexion échoue aussitôt → `fetchLinkPreview` rend `{ ok: false, reason: "network" }`, et aucune `uncaughtException` n'est émise.
- [ ] Hôte mixte (AAAA puis A, toutes publiques) → l'adresse IPv4 est contactée en premier.
- [ ] Hôte mixte dont l'IPv4 échoue → l'IPv6 est essayée ensuite (ordre préféré, pas d'exclusion).
- [ ] Toutes les adresses restent vérifiées avant toute connexion (une seule privée → refus `dns`), et `lookup` ne rend que l'adresse déjà vérifiée, sans résolution.
- [ ] `lookup` répond toujours de façon asynchrone (verrou de test).
- [ ] Lien collé, titre vide, aperçu en échec → le souhait est créé avec le nom du site sans `www.` comme titre (ex. `rolex.com`).
- [ ] Titre saisi → il est gardé ; titre vide et aperçu qui donne un titre → le titre de l'aperçu est gardé.
- [ ] Le journal reste à codes fixes : jamais d'URL ni d'hôte.

## Scénarios utilisateur (joués par /qa)
1. **Lien Rolex sans titre** : Antoine, dans la Wishlist, colle `https://www.rolex.com/watches/day-date/m228239-0033`, laisse le titre vide, ajoute. Le souhait apparaît avec le titre « rolex.com » (ou le titre lu si l'aperçu aboutit). Aucune erreur, la page reste utilisable. Variante mobile : oui. À jouer sur la preview Vercel (en local, l'IPv6 peut être joignable).
2. **Lien avec titre** : même lien, titre « Day-Date » saisi, ajouté avec ce titre.

## Données et sécurité
- Tables touchées : aucune. Pas de migration.
- RLS : inchangée ; l'ajout passe toujours par `wishlist.addItem` (registre).
- Lecture sécurisée (SSRF) touchée : tâches `[security]`, `security-auditor` après le reviewer.

## UI
- Aucun changement d'écran.

## Choix de nuit (tranchés par Claude, session du 2026-12-08, sans question)
- **Correctif du plantage** : callback de `lookup` différé par `process.nextTick` plutôt que désactiver `autoSelectFamily` ou poser un écouteur sur la socket : c'est la cause, et c'est le contrat de `dns.lookup` (toujours asynchrone).
- **Ordre des adresses** : IPv4 d'abord, IPv6 ensuite, ordre du DNS gardé dans chaque famille (tri stable). Pas d'exclusion de l'IPv6 : un site IPv6 seul reste lisible là où l'IPv6 sortante existe.
- **Délai** : inchangé (4 s pour tout). Un échec immédiat d'IPv6 ne consomme presque rien.
- **Titre de repli** : `hostname` du lien canonique, préfixe `www.` retiré (un seul, insensible à la casse), converti en Unicode (`domainToUnicode`) pour un domaine international, point final retiré, tronqué à 120 caractères (un nom long ne doit pas faire refuser un titre non saisi), puis validation normale du titre. Seulement quand le titre est vide ET que l'aperçu n'a pas donné de titre. Lien sur IP littérale : l'IP sert de titre (cas rare, déjà admis par la lecture sécurisée).
- **Test du plantage** : vraie socket vers une adresse dont le `connect()` échoue aussitôt (choisie par le test via `deps.connect`, hors des adresses vérifiées), écouteur `uncaughtException` posé pendant le test. Si l'adresse ne déclenche pas d'échec immédiat sur la CI Linux, le verrou d'asynchronisme de `lookup` reste la garde.

## Points non traités
- Nom de site à caractères trompeurs (homoglyphes, ex. cyrillique imitant « apple ») affiché en Unicode comme titre de repli : risque jugé faible (lien collé par l'utilisateur lui-même ; un titre d'aperçu peut déjà dire n'importe quoi). Parade possible plus tard : garder le punycode quand un label mêle plusieurs écritures.
- Ordre des files `nextTick` de Node : le correctif suppose que le rappel de `lookup` passe avant l'émission d'erreur de la socket (vrai en Node 24 et 25, verrouillé par les tests). À revérifier à chaque montée de version majeure de Node.

## Questions ouvertes
- Aucune. À vérifier par Antoine : le lien Rolex sur la preview Vercel avant fusion.
