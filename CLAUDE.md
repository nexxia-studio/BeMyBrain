# BeMyBrain

<!-- ≤ 100 lignes. Chaque ligne doit répondre oui à : « si je la retire, Claude se trompe ? » -->
<!-- Le détail vit dans docs/ et .claude/rules/ (chargés à la demande), pas ici. -->

## Contexte
- BeMyBrain est le « second cerveau » d'Antoine : un tableau de bord personnel qui centralise vie privée et vie pro (tâches, finances, santé, maison, clients).
- Produit Nexxia Labs. V1 : un seul compte (Antoine). Ensuite : multi-comptes par abonnement.
- Langue : code et identifiants en anglais ; noms de tests, docs, commits et réponses en français.
- Interlocuteur : Antoine, fondateur, profil technique. Pas d'explications de base, pas de jargon corporate.

## Stack
- App : Next.js (App Router) + React + TypeScript, Tailwind + shadcn/ui. Voir ADR-001.
- Données : Neon (Postgres) + Drizzle ORM, migrations versionnées dans `drizzle/`. Pas de Supabase sur ce projet.
- Auth : Managed Better Auth de Neon (ADR-003). Double authentification pas encore disponible : à revérifier avant la banque.
- Hébergement : Vercel. Production + previews (une branche Neon par preview) ; staging prêt à brancher, pas créé (ADR-005). Tâches planifiées : Vercel Cron.
- Package manager : pnpm. Tests : Vitest + Playwright.
- Commandes : `pnpm dev` · `pnpm test` · `pnpm vitest run <fichier>` · `pnpm lint` · `pnpm typecheck` · `pnpm e2e` · `pnpm db:generate` · `pnpm db:migrate`

## Constitution (non négociable)
1. Une session = une feature. Nouvelle feature → `/clear` puis `/feature <nom>`. Le plan entier s'exécute dans cette session via `subagent-driven-development` ; ce sont les sous-agents qui portent le contexte, pas la session.
2. Rien ne se code sans spec. Specs et plans vivent dans `docs/features/<nom>/` (spec.md, plan.md), pas dans `docs/superpowers/`.
3. TDD (skill `test-driven-development`). Pas de code sans test correspondant.
4. Fini = `reviewer` OK + `/qa` OK. « Ça devrait marcher » n'est pas un état.
5. Multi-comptes, double verrou (ADR-002) : toute table métier porte `workspace_id NOT NULL` + RLS activée dans la même migration, une policy par verbe. Et aucune lecture ni écriture hors des fonctions de `src/modules/<module>/`, qui filtrent sur le `workspaceId` de la session. Chaque module a un test d'isolation entre deux workspaces.
6. Argent en entiers `_cents`. Enums → CHECK constraints. Jamais de float monétaire.
7. Pas de nouvelle dépendance sans justification dans le plan. Pas de couche d'abstraction « au cas où ».
8. Secrets uniquement en variables d'environnement. Jamais dans le code, les docs ou les commits.
9. Prêt pour l'assistant IA : une seule base, et chaque module expose ses lectures dans `src/modules/<module>/queries.ts` (ADR-004). Pas de donnée métier stockée ailleurs.

## Workflow
0. Nouveau client Studio : `/brief-client <nom> <url>` d'abord (Firecrawl → brief, questions, curseurs design).
1. `/feature <nom>` sur **Opus** : `explorer` cartographie l'existant (via Graphify si `graphify-out/` existe) → `brainstorming` → spec → `writing-plans` → plan. Plan committé, puis `/clear` et `/model sonnet` pour l'exécution.
2. Exécution (session sur **Sonnet**) : `subagent-driven-development` en dispatchant **`subagent_type: implementer`** pour chaque tâche et **`subagent_type: reviewer`** pour les reviews, à la place des prompts par défaut du skill. L'implementer commit sur la branche de feature ; le reviewer relit `git diff <base>..HEAD`.
   - Relecture **par bloc** de tâches (base = commit d'avant le bloc), pas par tâche. Exceptions relues une par une : tâches `[security]` et tâches qui portent une migration.
   - Tests ciblés pendant une tâche (`pnpm vitest run <fichier>`, e2e du fichier concerné). Suite complète (`pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm e2e`) une seule fois, avant la PR.
3. Marquage `[security]` **obligatoire** dans le plan pour toute tâche qui touche une migration (`drizzle/`), la RLS ou une policy (`src/db/`), l'auth ou la session, une action du registre (`src/modules/actions/`), une action serveur qui écrit, ou les paiements. Tâche marquée `[security]` → dispatcher `security-auditor` après son reviewer. Aucun autre audit, pas d'audit de clôture. Rien ne le lance automatiquement.
4. `/qa <nom>` quand le plan est fini : `qa-tester` joue les scénarios de la spec dans le navigateur.
5. `/handoff` en fin de session : `scribe` met à jour docs/ et donne la commande de reprise.
6. Agents sans Bash restrictif : « lecture seule » est une convention écrite dans chaque agent, pas une barrière technique. Les commandes destructives sont bloquées dans `.claude/settings.json`.

## Git
- Une PR qui ne termine pas un ticket ne met pas son numéro (BRAIN-xx) dans son titre ni dans le nom de sa branche : Linear fermerait le ticket à la fusion. Dans la description, écrire "Refs BRAIN-xx".

## Docs (lire avant d'agir, mettre à jour après)
- Index : @docs/README.md
- État courant et prochaine étape : @docs/handoff.md
- Pièges connus : @docs/gotchas.md
- Architecture : docs/architecture.md · Feuille de route : docs/roadmap.md · Décisions : docs/decisions/ · Specs : docs/features/
- Règles par zone de code : .claude/rules/ (chargées automatiquement selon le fichier touché)

## Design
- Direction : liquid glass + grille bento, références dans `docs/design/references/`. Charte : DESIGN.md (Impeccable). Contexte produit : PRODUCT.md. Méthode et goût : skill `nexxia-design` (se déclenche seul ; méthode, curseurs, sourcing, `references/anti-slop.md`). Ne jamais inventer une couleur ou une police hors DESIGN.md.
- Animation : ADR-006 (Motion pour l'interface, GSAP pour les moments signature). Avant de livrer une UI : anti-slop puis `/impeccable critique`.

## Format des réponses
- Antoine est technique mais lit en responsable produit : réponses ≤ 10 lignes hors code, vocabulaire produit, le détail technique va dans les fichiers ou sur demande.
- Action d'abord, justification après. Pas de préambule, pas de récapitulatif de la demande, pas de conclusion.
- Restituer l'état courant en une ligne quand une tâche s'étale sur plusieurs tours ; une seule prochaine étape à la fin.
- Proposer 2–3 options avec un avis tranché quand un choix structure la suite (archi, design, périmètre). Sinon, faire.
- Signaler une incohérence de schéma ou de plan AVANT de construire dessus.

## Contexte et compaction
- Après deux corrections ratées sur le même point : `/clear`, reformuler, repartir de la spec.
- En compactant, toujours conserver : la liste des fichiers modifiés, la tâche en cours du plan, les tests rouges.
