-- Tâche 25 (BRAIN-9, PR B). Additive : un droit de colonne. 0012 ne laissait pas INSERT (id), or l'identifiant
-- du lien sert d'AAD au chiffrement du jeton (AES-GCM) : il doit être connu AVANT l'INSERT pour écrire
-- token_ciphertext (aucun UPDATE de cette colonne n'est accordé, et RETURNING ne la précède pas). L'app pose
-- un uuid aléatoire ; id est la clé primaire (une collision est refusée en 23505, un id d'une autre ligne ne
-- donne accès à rien : la RLS et la FK composite (workspace_id, list_id) restent les barrières).
GRANT INSERT (id) ON public.shopping_share_links TO app_backend;
