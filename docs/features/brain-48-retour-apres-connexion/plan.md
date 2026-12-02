# Plan — Retour sur la page demandée après connexion (BRAIN-48)

**Spec** : `spec.md` · **Branche** : `fix/brain-48-retour-apres-connexion` · **Créé le** : 2026-12-02

Aucune dépendance ajoutée. Aucune migration.

## Tâches
- [ ] **1. Ajouter `next` au renvoi vers /login du proxy** [security]
  - Fichiers : `src/proxy.ts`, `src/proxy.test.ts`, `src/lib/auth/return-path.test.ts`
  - Mise en œuvre : après l'appel au middleware, si la requête n'est PAS une Server Action et que la réponse est un renvoi vers `/login` (`isLoginRedirect`), reconstruire `Location` : URL du SDK, `search` vidé, puis `next` = `returnPath(request.nextUrl.pathname, appOrigin(request.headers))` si non null et différent de `/` et de `HOME_PATH`. Même statut, cookies `set-cookie` du SDK conservés. Branche Server Action (`passThrough`) et `/l/*` intouchées. Aucune autre fonction de validation.
  - Tests à écrire d'abord :
    - `src/proxy.test.ts` (requêtes avec en-têtes `host` et `x-forwarded-proto`, comme Next les pose) : « GET /tasks/<id> sans session → /login?next=%2Ftasks%2F<id> » ; « /tasks?next=//evil.com → Location exactement /login?next=%2Ftasks » ; « paramètres de la page jetés » ; « / et /dashboard → /login sans paramètre » ; « chemin à %2F encodé → /login sans paramètre » ; « sans en-têtes d'origine → /login sans paramètre » ; « Server Action sans session : passage inchangé » ; « /l/<jeton> inchangé » ; « session reconnue : pas de redirection ».
    - `src/lib/auth/return-path.test.ts` : `https://app@evil.test/`, `/./login`, `/../login` → null ; compléter `%2F%2Fevil.com`, `/%2F%2Fevil`, `https://evil.com` si absents.
  - Fini quand : tests ciblés verts, `pnpm typecheck` vert, reviewer OK puis `security-auditor` OK.
- [ ] **2. e2e du retour après connexion (pages et Wishlist)**
  - Fichiers : `e2e/retour-apres-connexion.spec.ts` (nouveau), `scripts/ci/e2e-parts.json` (entrée du nouveau fichier, sinon `e2e-parts.test.ts` échoue)
  - Test : `test.use({ storageState: { cookies: [], origins: [] }, locale: "fr-FR" })`, cookies vidés en `beforeEach`.
    - « /tasks sans session → /login?next=%2Ftasks → connexion → /tasks ».
    - Paramétré par `REMOTE_IMAGE_LIST_PAGES = ["/lists/wishlist"]` (BRAIN-100 y ajoutera Courses et Bucket) : « page → /login?next=… → connexion → même page ; réponse du document de la page (attendue par `page.waitForResponse`) avec `img-src` contenant `https:` ; image `https://img.e2e.test/p.png` (PNG servi par `page.route`, ajoutée au DOM par `page.evaluate`) avec `naturalWidth > 0` ».
    - Vérification seulement : « connecté sur /settings, cookies d'auth retirés, clic sur un lien de navigation vers /tasks (navigation côté client) → /login?next=%2Ftasks ». Si autre résultat : marquer `test.fixme` avec la cause, la signaler, aucun correctif d'office.
  - Fini quand : fichier vert sur `next start` (`--project=desktop --project=mobile`, `--workers=1`), `pnpm vitest run scripts/ci/e2e-parts.test.ts` vert, reviewer OK.

## Avant la PR
- Suite complète une fois : `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm e2e`.
- PR « fix(auth): retour sur la page demandée après connexion (BRAIN-48) », `Closes BRAIN-48`. Pas de fusion.

## Corrections QA
- Tâche 2 : l'image de test vient de `probeRemoteImage` (`e2e/csp.ts`, hôte `images.e2e-envies.test`) au lieu de `https://img.e2e.test/p.png` ; équivalent, `img-src https:` admet tout hôte.

## Terminé
