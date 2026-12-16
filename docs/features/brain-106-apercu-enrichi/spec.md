# Spec — BRAIN-106 : prix, marque et catégorie remplis depuis le lien

**Créée le** : 2026-12-14 · **Statut** : validée (session de nuit, choix notés plus bas) · **Plan** : `plan.md`
**Sources** : ticket BRAIN-106 (description du 30/11, décisions du 02/12, ajout du 14/12 sur Rolex). 3e PR de la série Wishlist enrichie ; elle ferme BRAIN-106.

## Objectif
Quand Antoine colle le lien d'un produit dans la Wishlist, le formulaire se remplit seul autant que la page le permet (titre, photo, **prix, marque, catégorie**), sans jamais écraser ce qu'il a saisi, et quand un site refuse la lecture, le journal dit pourquoi.

## Contexte
- La spec des listes (`docs/features/listes/spec.md`) mettait le « prix automatique » hors périmètre : BRAIN-106 lève cette exclusion (demande d'Antoine du 30/11).
- Lecture sécurisée existante : `src/modules/wishlist/link-preview.ts` (https seul, toutes les adresses vérifiées, 3 redirections, 512 Kio, 4 s, JSON-LD borné). Le correctif BRAIN-121 (#43) : rappel de `lookup` différé (`process.nextTick`), IPv4 d'abord. **Ne doit pas régresser.**

## Hors périmètre
- Suivi de baisse de prix, devises autres que l'euro (un prix dans une autre devise n'est pas converti : rien n'est rempli).
- Service tiers de lecture de pages (payant, il verrait les liens enregistrés).
- Lecture propre à un site (sélecteurs HTML d'Amazon, `a-offscreen`, etc.) : seules les données structurées standard (JSON-LD, Open Graph, `<title>`) sont lues.
- Table d'apprentissage des corrections de catégorie : une correction ne vaut que pour ce souhait (option A du 02/12).
- Affichage de la fiche produit détaillée (photo · marque · titre · prix · lien) : BRAIN-100. Ici, la marque s'affiche seulement dans la ligne du souhait.
- Décompression gzip/br de la page lue : on reste en `Accept-Encoding: identity`.
- Pré-remplissage de la catégorie côté serveur (ajout envoyé avant la fin de l'aperçu) : la catégorie envoyée par le formulaire est gardée.

## Règles de lecture

### Prix → `price_cents` (existant)
1. JSON-LD `Product.offers` : objet `Offer`, tableau d'`Offer` (premier en euro), ou `AggregateOffer` (`price`, sinon `lowPrice`). `priceCurrency` doit valoir `EUR` (casse ignorée), sur l'offre ou, à défaut, sur le Product. Sinon : pas de prix JSON-LD.
2. Sinon `<meta property="product:price:amount">` avec `product:price:currency` = `EUR` (repli : `og:price:amount` / `og:price:currency`).
3. Valeur admise : nombre JSON fini ou chaîne `^\d{1,7}([.,]\d{1,2})?$`. Converti en centimes par lecture des chiffres, jamais en flottant ; ≤ 1 000 000 € (`PRICE_MAX_CENTS`) ; 0 € refusé (prix absent, pas gratuit). Tout le reste → pas de prix.

### Marque → nouvelle colonne `wishlist_items.brand` (≤ 60)
1. JSON-LD `Product.brand` : chaîne, objet `{ name }` (`Brand` ou `Organization`), ou tableau (premier).
2. Sinon `og:site_name`, **sauf** places de marché : hôte de la page (après redirections) dont le domaine est `amazon.*`, `fnac.*` (`fnac.com`, `fnac.be`…), `bol.com`, `zalando.*`, `coolblue.*` → marque vide.
3. Nettoyée par `cleanText` (même règle que le titre), coupée à 60 caractères sans casser un graphème ; vide → pas de marque.

### Catégorie → clé de catégorie de base (`categories/base.ts`, liste `wishlist`)
- Une seule fonction pure, `classifyWishlistCategory({ category, title, brand })` → `{ key, source }`, modèle `classifyAisle` : `Product.category` d'abord (texte, ou dernier segment d'un chemin « A > B > C »), puis mots-clés du titre et de la marque, sinon `other`.
- Dictionnaire de mots-clés FR/EN par clé (`tech`, `home`, `kitchen`, `clothing`, `beautyHealth`, `sport`, `leisureCulture`, `travel`, `gifts`), mot entier, accents et casse ignorés, expression la plus longue d'abord. Marques connues incluses (ex. `airpods`, `iphone`, `apple`, `samsung`, `dyson`, `nike`, `lego`…).
- Côté formulaire, la clé est traduite en catégorie du workspace par sa clé ; clé absente (catégorie supprimée) → « Autre ».

### Pré-remplissage (formulaire, ajout et modification)
- Titre, prix, marque : remplis seulement si le champ est vide au retour de l'aperçu.
- Catégorie : remplie seulement si elle n'a pas été touchée à la main depuis l'ouverture du formulaire et qu'elle vaut encore « Autre ».
- Tout champ reste modifiable avant l'enregistrement. Le prix s'affiche au format de saisie de la langue (`579,00` en français).
- Côté serveur (`addWishlistItem`, envoi avant la fin de l'aperçu) : prix et marque vides complétés par l'aperçu, comme le titre aujourd'hui. La catégorie n'est pas touchée. Le formulaire envoie `fillFromPreview: false` dès que son aperçu a abouti pour le lien envoyé : un prix ou une marque effacés volontairement ne sont pas remis par le serveur. Seul le booléen `false` coupe ce complément (le titre de repli reste actif).

### Journal d'échec (codes fixes, jamais l'URL, l'hôte, l'adresse ni le contenu)
- `timeout` : délai de 4 s dépassé.
- `refused` : connexion refusée (`ECONNREFUSED`).
- `reset` : connexion coupée (`ECONNRESET`, `EPIPE`, fin de flux prématurée, `socket hang up`).
- `unreachable` : réseau ou hôte injoignable (`ENETUNREACH`, `EHOSTUNREACH`, `EADDRNOTAVAIL`, `EAFNOSUPPORT`).
- `tls` : échec TLS ou certificat (codes `ERR_TLS_*`, `CERT_*`, `UNABLE_TO_*`, `DEPTH_ZERO_*`, `SELF_SIGNED_*`, `ERR_SSL_*`, `HOSTNAME_MISMATCH`).
- `blocked` (401, 403, 429, 503) et `status` (autre non-2xx) : avec le statut HTTP, ex. `aperçu en échec : blocked 403`. Le statut est un nombre à 3 chiffres, jamais un texte de la réponse.
- `bot_page` : page 2xx reconnue comme contrôle anti-robot (marqueurs fixes, insensibles à la casse. Dans tout le HTML lu (512 Kio) : `cf-chl`, `px-captcha`, `_Incapsula_`, `captcha-delivery` (DataDome), `validateCaptcha` (formulaire de la page de contrôle d'Amazon). Dans le seul `<title>` : `Robot Check`, `Access Denied`, `Just a moment`, `Attention Required`, `captcha`. Jamais le mot « captcha » seul dans le HTML : une vraie boutique charge reCAPTCHA) **et** sans aucun titre produit lisible.
- `network` : toute autre erreur réseau.
- Inchangés : `url_refused`, `dns`, `redirect`, `not_html`, `too_large`, `rate_limited`, `exception`.

### En-têtes de la lecture
- User-Agent de navigateur (Safari macOS récent), `Accept` de navigateur, `Accept-Language: fr-BE,fr;q=0.9,en;q=0.8`. `Accept-Encoding: identity` et `Connection: close` gardés. Aucun cookie, aucune exécution de script.

## Critères d'acceptation
- [ ] Page avec JSON-LD Product `offers: { price: "579.00", priceCurrency: "EUR" }` → l'aperçu rend `priceCents: 57900`.
- [ ] `offers` en tableau (USD puis EUR) → le prix en euro ; seulement USD → pas de prix ; `AggregateOffer` sans `price` → `lowPrice`.
- [ ] Pas de JSON-LD, `product:price:amount=19,90` + `product:price:currency=EUR` → 1990 ; devise absente ou autre → pas de prix.
- [ ] Prix `1e3`, `-5`, `12.345`, `0`, `2000000`, chaîne vide, objet → pas de prix (aucune exception).
- [ ] `Product.brand` en chaîne, en `{ "@type": "Brand", name }`, en tableau → marque lue ; > 60 caractères → coupée à 60 ; caractère de contrôle → pas de marque.
- [ ] Sans marque JSON-LD, `og:site_name="Apple"` sur `apple.com` → « Apple » ; même cas sur `www.amazon.fr`, `fnac.be`, `bol.com`, `zalando.be`, `coolblue.be` → pas de marque.
- [ ] `classifyWishlistCategory` : `category: "Electronics > Headphones"` → `tech` ; titre « AirPods Pro 2 » → `tech` ; titre « Robe en lin » → `clothing` ; titre « Day-Date », marque « Rolex » → `clothing` (montres rangées dans Mode, choix de nuit) ; rien de reconnu → `other` (`source: "fallback"`). Jeu de référence ≥ 90 % bien classé.
- [ ] Formulaire : aperçu `{ title, priceCents: 57900, brand: "Apple", categoryKey: "tech" }`, champs vides et catégorie intacte → titre, `579,00`, « Apple » et Tech posés. Champ déjà saisi ou catégorie touchée → inchangé.
- [ ] Ajout envoyé avec lien, prix et marque vides : le souhait enregistré porte le prix et la marque de l'aperçu ; prix ou marque saisis → gardés.
- [ ] La marque saisie est enregistrée (ajout et modification), effacée par un champ vide en modification, affichée dans la ligne du souhait ; > 60 caractères → refus `brand_too_long`.
- [ ] Migration 0017 : colonne `brand text` nullable, CHECK (`brand is null or (char_length(brand) <= 60 and char_length(btrim(brand)) >= 1)`, valeur brute bornée : audit de la tâche 1), GRANT INSERT et UPDATE sur la seule colonne `brand` pour `app_backend`, aucun autre droit changé ; RLS inchangée ; isolation entre deux workspaces vérifiée sur la marque.
- [ ] Journal : chaque code ci-dessus est produit par le cas qui lui correspond (tests sur serveur local : refus, coupure, 403, 404, page captcha, délai) ; aucun journal ne contient l'URL, l'hôte ni une adresse.
- [ ] Non-régression #43 : tous les tests de `link-preview.test.ts` existants restent verts (lookup asynchrone, IPv4 d'abord, aucune `uncaughtException`).
- [ ] La requête sortante porte le User-Agent et les en-têtes de navigateur (test sur la requête reçue par le serveur local).

## Scénarios utilisateur (joués par /qa, sur la preview Vercel)
1. **Produit avec données structurées** : Antoine ouvre la Wishlist, colle le lien d'une fiche produit qui publie son JSON-LD (ex. une boutique Shopify ou apple.com/fr), quitte le champ. Titre, photo, prix en euro, marque et catégorie se remplissent ; il change la catégorie, ajoute ; la ligne montre marque, prix et la catégorie choisie. Variante mobile : oui (390 px).
2. **Champs déjà saisis** : il saisit d'abord le titre « Mes écouteurs » et le prix « 200 », colle le lien : titre et prix restent les siens, la marque et la catégorie se remplissent.
3. **Rolex** : `https://www.rolex.com/watches/day-date/m228239-0033`. Si le site bloque : aucun blocage du formulaire, titre de repli « rolex.com » à l'ajout ; le journal Vercel montre un code précis (ex. `blocked 403`, `reset`, `tls`), sans l'URL. Si le titre est lu : « Day-Date » ou équivalent.
4. **Amazon** : un lien `amazon.fr`. Mesurer ce que voit la preview (`blocked`, `bot_page` ou titre lu). Jamais de marque issue de `og:site_name`.
5. **Marque à la main** : modifier un souhait, saisir « Nike », enregistrer ; la ligne affiche Nike ; vider le champ, enregistrer : la marque disparaît.

## Données et sécurité
- Tables touchées : `wishlist_items`. Nouvelle colonne : `brand text NULL` (CHECK : 60 caractères au plus, au moins un caractère hors espaces). Migration additive `0017_wishlist_brand`.
- Droits : `GRANT INSERT (brand), UPDATE (brand) ON wishlist_items TO app_backend`. Aucun droit pour `app_guest` (la Wishlist n'est pas partagée).
- RLS : inchangée (policies de 0016, `app.is_workspace_member`). Lectures et écritures par `src/modules/wishlist/` seulement, filtrées sur le `workspaceId` de la session.
- Registre : `wishlist.addItem` et `wishlist.updateItem` acceptent `brand` (zod, `.describe()` en dernier) ; `wishlist.listItems` rend `brand`. Le texte vient d'une page tierce ou de l'utilisateur : même traitement que le titre (BRAIN-94 avant tout branchement de l'assistant).
- Lecture sécurisée (SSRF) touchée (en-têtes, classement des erreurs, lecture de nouveaux champs) : tâches `[security]`, `security-auditor` après le reviewer.
- Argent : prix en centimes entiers, aucun flottant. Pas de paiement.

## UI
- Écrans : formulaire d'ajout et de modification d'un souhait (`WishlistForm`), ligne d'un souhait (`WishlistRow`). Aucune maquette : champ « Marque » sous le titre, même style que les champs existants ; dans la ligne, la marque précède le prix dans la ligne de détails, même ton secondaire.
- Textes : `wishlist.form.brandLabel`, `wishlist.form.brandPlaceholder`, `wishlist.errors.brand_too_long`, FR et EN.

## Choix de nuit (tranchés par Claude, session du 2026-12-14, sans question)
- **Numéro de migration** : `0017`, prochain libre sur `main` (journal à 0016). La PR #37 (To-do Pro, ouverte) prend aussi 0017-0018 : la PR fusionnée en second renumérote la sienne (fichier, snapshot, journal). Signalé dans la PR.
- **User-Agent de navigateur** : essayé comme demandé le 14/12, contre le piège noté le 30/11 (« ne pas usurper un navigateur »), que cette décision remplace. Mesure locale du 14/12 : Rolex répond 403 en 0,08 s avec les deux User-Agent (blocage Akamai qui ne dépend pas de l'en-tête) ; Amazon répond 200 avec le User-Agent Safari depuis une IP résidentielle, page sans og ni JSON-LD (titre seul, par `<title>`). À remesurer depuis la preview (scénarios 3 et 4).
- **Limite assumée** : un site qui bloque malgré les en-têtes de navigateur (Rolex, et Amazon depuis les IP de Vercel si c'est le cas) n'est pas contourné : le titre se saisit à la main (repli « rolex.com »). Pas d'empreinte TLS imitée, pas de service tiers.
- **Montres** : rangées en `clothing` (« Mode »), faute de catégorie Bijoux dans les catégories de base.
- **Prix 0 €** : traité comme absent (souvent un prix non renseigné sur la page).
- **Prix en virgule** : un seul lecteur pour le JSON-LD et les balises meta, qui admet le point (schema.org) et la virgule (boutiques européennes, `579,00`). Séparateur de milliers, espace ou symbole → refus.
- **Catégorie « vide »** : une catégorie n'est jamais vide (défaut « Autre ») ; « vide » = « Autre » et non touchée à la main.
- **Catégorie côté serveur** : pas de déduction à l'ajout côté serveur (il faudrait lire les catégories par clé hors registre) ; le formulaire l'envoie déjà. Ajout très rapide avant la fin de l'aperçu → catégorie « Autre », modifiable.
- **Marque en modification** : champ vide = marque effacée (`null`), comme le prix.
- **Places de marché** : reconnues par le domaine de la page finale (après redirections), liste fixe : `amazon`, `fnac`, `bol.com`, `zalando`, `coolblue`.
- **`bot_page`** : seulement si aucun titre produit (JSON-LD ou og:title) n'est lu ; une vraie page qui contient le mot « captcha » ailleurs garde son aperçu.
- **Statut HTTP dans le journal** : le nombre est journalisé (aucune donnée personnelle), jamais le texte de la réponse.
- **e2e** : la lecture d'une vraie page n'est pas testée en e2e (hôte réel instable, localhost refusé par la lecture sécurisée). Pré-remplissage couvert par les tests unitaires du formulaire (aperçu simulé) et par `/qa` sur la preview ; un e2e couvre la marque saisie à la main.

## Points non traités
- Caractères vides à l'écran mais classés lettres ou symboles (U+3164, U+115F, U+2800…) : acceptés par `cleanText` (titres, rayons, catégories, marque), une marque peut paraître vide. Défaut antérieur, commun à tous les libellés : à traiter dans `cleanText` (audit de la tâche 2).
- Injection par libellé : `wishlist.listItems` rend désormais `brand`, qui peut venir d'une page tierce. Description d'outil : donnée, jamais instruction. BRAIN-94 doit couvrir la marque avant tout branchement de l'assistant.
- `fetchHop` essaie l'adresse suivante après un refus HTTP (`blocked`, `status`) : une requête de plus vers un site qui refuse déjà ; le statut journalisé est celui de la dernière tentative. Antérieur à BRAIN-106.
- Classement : « Nike Air Force 1 » va en Sport (la marque en tête du titre l'emporte à longueur égale sur « shoes ») ; « Chaussures de running » + Nike va en Mode (titre cherché avant la marque). Choix produit à revoir si gênant.

## Questions ouvertes
- Aucune bloquante. À vérifier par Antoine sur la preview : scénarios 3 (Rolex) et 4 (Amazon), et le code de journal obtenu.
