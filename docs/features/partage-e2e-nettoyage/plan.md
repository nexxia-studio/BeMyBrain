# Plan : partage e2e (BRAIN-107)

1. [security] `e2e/listes-partage.spec.ts` : fixture `tidy` (nettoyage), attente des réponses d'action avant rechargement, articles de l'invité notés dès l'ajout, clic propriétaire fiabilisé.
2. [security] Nouveau test « régénérer le lien, puis ajouter avec l'ancien jeton → refusé ».
3. Local : fichier en entier (desktop + mobile), `next start` sur un port libre.
4. `security-auditor` sur `git diff origin/main..HEAD`.
5. PR « test(e2e): partage, nettoyage et test de l'ancien jeton (BRAIN-107) », étiquette `e2e-complet`, 2 suites vertes de suite.
