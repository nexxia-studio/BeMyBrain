## QA — BRAIN-83 Défilement — 2026-11-30
Build de production (`pnpm build`, `next start` port 3270) sur `feat/brain-83-defilement` (6777322 + docs). Chromium, 390×844 tactile (`isMobile`, `hasTouch`), locale fr-FR ; 1280 px pour la variante ordinateur. Compte e2e. Script Playwright hors dépôt. Captures : `qa-captures/`. Console et réseau : aucune erreur, aucune requête 4xx/5xx sur toutes les pages jouées.

### Scénarios
| # | Scénario | Résultat | Preuve |
|---|---|---|---|
| 1 | Barre au défilement (mobile) | PASS | s1-1, s1-2, s1-3 : +200 px cachée (`inert`, `visibility:hidden`) ; −50 px revient ; 2 écrans puis −200 px reste cachée ; retour en haut visible |
| 2 | Page courte (Réglages) | PASS | s2-reglages : scrollHeight = innerHeight, barre jamais cachée même à la molette |
| 3 | Ajout enchaîné aux Courses | PASS | s3-0 à s3-3 : focus sur le champ après le tap, bouton rond masqué pendant la saisie, 3 libellés + Entrée = 3 articles, champ vide et focalisé à chaque fois, « Fermer » → focus rendu au bouton rond |
| 4 | Dernier article | PASS | s4-1 : barre cachée, bas de liste, dernier article à 729 px, bouton rond à 762 px (dernier article entièrement au-dessus) |
| 5 | Page invitée `/l/<jeton>` | PASS | s5-1 à s5-4 : pas de barre, bouton rond en bas à droite (x 318, y 762), 2 articles ajoutés (champ vidé, focus gardé), fermeture avec focus sur le bouton, liste longue : dernier article à 698 px < bouton à 762 px |
| Ordinateur (1280 px) | Variante | PASS | desktop-courses : barre absente (`display:none`), champ collant présent, pas de bouton rond |

### Critères d'acceptation
| Critère | Résultat | Note |
|---|---|---|
| 200 px bas cache, 50 px haut rend | PASS | s1 |
| 2 écrans puis −200 px reste cachée ; haut = visible | PASS | s1-3 |
| Page courte : jamais cachée | PASS | s2 |
| Champ focalisé / dialogue / menu / palette : barre visible | PASS (dialogue d'ajout rapide, menu d'article), palette non rejouée séparément | ac4-dialogue : molette 400 px dialogue ouvert, barre visible |
| Cachée : `inert`, hors écran ; reduced-motion = fondu 120 ms | PASS | `inert` vrai, `translate` hors écran ; `prefers-reduced-motion` : transition `opacity` 0,12 s, pas de translate ni de flou. Fluidité du flou : non vérifiable ici |
| Ordinateur inchangé | PASS | |
| Courses mobile : pas de champ collant, bouton rond bas droite, au-dessus de la barre, descend avec elle | PASS | 56×56, fond primaire, ombre, 16 px au-dessus de la barre ; 762 px quand la barre est cachée (s3-0, s4-1) |
| Tap : focus synchrone, clavier | PARTIEL | Focus dans le champ après le tap vérifié ; clavier iOS réel non vérifiable hors iPhone |
| Entrée ×3 | PASS | s3-2 |
| Fermer / Échap : focus sur le bouton rond ; tap liste champ vide ferme | PASS | Champ non vide : tap hors du formulaire laisse la saisie ouverte (conforme). Échap avec focus dans le champ ferme même non vide (code `QuickAddField.tsx`) |
| Dernier article au-dessus du bouton | PASS | s4-1 |
| Glisser de rayon : bouton effacé et inerte, revient au dépôt et à l'annulation | PASS (dépôt, annulation Échap) ; liste vidée en plein glisser (temps réel) NON joué | opacité 0 et `inert` pendant (s4-4), 1 après |
| Défilement sans geste ou focus dans la barre : pas de cache | PASS | `scrollBy` sans geste et focus sur un lien de barre |
| Réserve de bas de liste selon la barre ; pas de clignotement page courte | PARTIEL | Réserve suivie (barre cachée : fin de page plus basse de 90 px environ, maxScroll 791 contre 881 barre visible). Cas limite « page courte à une réserve près » : montage non réussi (cale ajoutée sans effet), NON joué : un seul changement de `data-hidden` observé |
| Veto levé hors Courses (suppression de tâche puis page plus haute) | NON joué | |
| Bulle « Article supprimé » à 12 px au-dessus du bouton rond, barre visible ou cachée | PASS | 12 px dans les deux cas (s4-3, s4-5) |
| « Fermer » : icône X, 44 px, nom « Fermer » | PASS | 44×44, svg, `getByRole(name "Fermer")` |
| Mêmes comportements sur `/l/<jeton>` | PASS | s5 |

### Échecs détaillés
Aucun.

### Hors spec mais observé
- Frappe perdue pendant l'enregistrement : en tapant un article toutes les 500 ms, un sur deux est perdu (14 saisis, 7 ajoutés), le champ étant inerte le temps de l'ajout (comportement connu, gotchas). À 1,3 s d'intervalle, aucune perte.
- Un article de test préexistant (« Sel mx… ») traînait sur le compte e2e avant mon passage ; laissé en place.
- Après Échap sur la boîte « Ajouter rapidement », le focus reste sur le bouton central de la barre : la barre ne se cache pas tant qu'on ne le quitte pas (voulu par la règle « focus dans la barre »).

### Limites
Clavier iOS réel, rebond élastique, fluidité du flou, lancer à inertie longue : non vérifiables hors iPhone (déjà validés par Antoine sur 6777322). Défilement jouable seulement à la molette (la page longue des tâches est complétée par une cale de 4000 px). Pas de test sur le seul scénario « liste vidée en plein glisser ».

### Nettoyage
Articles `QA …` supprimés (restes : 0), lien de partage révoqué (le lien répond « Ce lien n'est plus valide »), serveur arrêté par PID. Les captures contiennent le libellé d'un article préexistant, aucun secret ni URL de base.
