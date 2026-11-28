CREATE TABLE "shopping_share_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"list_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"token_ciphertext" text,
	"created_by_user_id" uuid DEFAULT app.current_user_id() NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "shopping_share_links_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "shopping_share_links_token_hash_check" CHECK ("shopping_share_links"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "shopping_share_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shopping_share_links" ADD CONSTRAINT "shopping_share_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_share_links" ADD CONSTRAINT "shopping_share_links_list_fk" FOREIGN KEY ("workspace_id","list_id") REFERENCES "public"."shopping_lists"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shopping_share_links_active_list_idx" ON "shopping_share_links" USING btree ("workspace_id","list_id") WHERE "shopping_share_links"."revoked_at" is null;--> statement-breakpoint
CREATE POLICY "shopping_share_links_select" ON "shopping_share_links" AS PERMISSIVE FOR SELECT TO "app_backend" USING (app.is_workspace_member("shopping_share_links"."workspace_id"));--> statement-breakpoint
CREATE POLICY "shopping_share_links_insert" ON "shopping_share_links" AS PERMISSIVE FOR INSERT TO "app_backend" WITH CHECK (app.is_workspace_member("shopping_share_links"."workspace_id"));--> statement-breakpoint
CREATE POLICY "shopping_share_links_update" ON "shopping_share_links" AS PERMISSIVE FOR UPDATE TO "app_backend" USING (app.is_workspace_member("shopping_share_links"."workspace_id")) WITH CHECK (app.is_workspace_member("shopping_share_links"."workspace_id"));--> statement-breakpoint

-- Liens de partage (BRAIN-9, PR B, tâche 19). Additive : une table neuve, deux fonctions, un droit de colonne.
-- Ordre : tables, RLS, FK, index, policies (ci-dessus), puis fonctions, triggers, GRANT.

-- Verrou consultatif d'une liste : UNE définition pour l'app (lockList) et les fonctions d'invité (0013), qui
-- doivent sérialiser leurs ajouts avant de compter les 300 articles. Même clé que l'app d'avant (nom en
-- minuscules, graine 0) : un verrou pris par l'ancien code reste compatible. SECURITY INVOKER ; appelée depuis
-- des DEFINER, elle tourne en propriétaire : search_path = pg_catalog, pg_temp (pg_temp en DERNIER) et types
-- qualifiés, sinon pg_temp serait consulté en premier pour les types.
CREATE FUNCTION app.shopping_list_lock_key(list_id pg_catalog.uuid) RETURNS pg_catalog.int8
  LANGUAGE sql IMMUTABLE PARALLEL SAFE SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.hashtextextended('shopping.list:' OPERATOR(pg_catalog.||) list_id::pg_catalog.text, 0)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.shopping_list_lock_key(uuid) FROM PUBLIC;
--> statement-breakpoint
-- proowner = neondb_owner : tombe sous le REVOKE par défaut de 0005, GRANT explicite (gotcha).
GRANT EXECUTE ON FUNCTION app.shopping_list_lock_key(uuid) TO app_backend;
--> statement-breakpoint

-- channel_id : Révoquer et Régénérer le changent (spec). Choix : GRANT UPDATE (channel_id) + trigger qui
-- remplace toute valeur écrite par gen_random_uuid(), plutôt qu'une fonction SECURITY DEFINER. Raison : pas
-- d'élévation de privilège ni de contrôle d'appartenance à réécrire, la RLS de shopping_lists_update (membre
-- du workspace) reste la seule barrière ; l'app ne peut ni choisir ni copier un canal (valeur toujours
-- aléatoire et posée par la base, jamais celle d'une autre liste). Le droit d'INSERT reste refusé (défaut).
CREATE FUNCTION app.rotate_shopping_channel() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.channel_id IS DISTINCT FROM OLD.channel_id THEN
    NEW.channel_id := gen_random_uuid();
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.rotate_shopping_channel() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER shopping_lists_rotate_channel BEFORE UPDATE ON public.shopping_lists
  FOR EACH ROW EXECUTE FUNCTION app.rotate_shopping_channel();
--> statement-breakpoint
GRANT UPDATE (channel_id) ON public.shopping_lists TO app_backend;
--> statement-breakpoint

-- revoked_at ne se pose qu'une fois (NULL vers une date) et prend l'heure de la base : un lien révoqué ne
-- ressuscite pas, aucune date future ou passée n'est choisie par l'app. Même forme que guard_shopping_rev.
CREATE FUNCTION app.guard_share_link_revocation() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL THEN
      RAISE EXCEPTION 'shopping_share_links.revoked_at ne se pose qu''une fois' USING ERRCODE = 'check_violation';
    END IF;
    NEW.revoked_at := now();
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.guard_share_link_revocation() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER shopping_share_links_guard_revocation BEFORE UPDATE ON public.shopping_share_links
  FOR EACH ROW EXECUTE FUNCTION app.guard_share_link_revocation();
--> statement-breakpoint
CREATE TRIGGER shopping_share_links_set_updated_at BEFORE UPDATE ON public.shopping_share_links
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
--> statement-breakpoint

-- Droits d'app_backend, par colonne. SELECT : tout sauf token_hash (jamais lisible : ni SELECT *, ni
-- RETURNING token_hash ; le code liste ses colonnes). token_ciphertext : lu par la seule revealShareLink.
-- INSERT : id, workspace_id, list_id, token_hash, token_ciphertext. id est posé par le serveur (randomUUID,
-- jamais d'un paramètre) : il sert d'AAD au chiffrement du jeton, or token_ciphertext ne peut plus être
-- modifié après l'INSERT. Une collision est refusée en 23505 par la clé primaire ; la RLS et la FK composite
-- (workspace_id, list_id) restent les barrières. Jamais created_by_user_id (défaut = utilisateur connecté),
-- revoked_at, horodatages.
-- UPDATE : revoked_at seulement (le jeton ne change jamais : régénérer = nouvelle ligne). Pas de DELETE.
GRANT SELECT (id, workspace_id, list_id, token_ciphertext, created_by_user_id, revoked_at, created_at, updated_at)
  ON public.shopping_share_links TO app_backend;
--> statement-breakpoint
GRANT INSERT (id, workspace_id, list_id, token_hash, token_ciphertext) ON public.shopping_share_links TO app_backend;
--> statement-breakpoint
GRANT UPDATE (revoked_at) ON public.shopping_share_links TO app_backend;
