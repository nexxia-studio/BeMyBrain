-- Rôle app_guest, schéma guest et lectures de l'invité (BRAIN-9, PR B, tâche 20, spec « Mécanisme exact »).
-- Additive : un rôle, un schéma, trois fonctions ; aucune table ni colonne touchée, l'ancien code les ignore.
-- Écrite à la main (drizzle-kit generate --custom). Ordre : tables (0011, 0012), puis rôle, schéma, fonctions,
-- REVOKE, GRANT. Les écritures de l'invité (guest.add_item, guest.set_checked) viennent à la tâche 21.

-- Rôle créé en SQL (jamais par la console Neon : il hériterait de neon_superuser et contournerait la RLS).
-- Aucun mot de passe ici : il est posé hors migration (CI, comme celui d'app_backend ; tâche 22).
-- Idempotent : rejouable sur une branche qui porte déjà le rôle (copie d'une branche parente).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_guest') THEN
    CREATE ROLE app_guest LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;
--> statement-breakpoint

-- app_guest n'a AUCUN droit de table : aucun GRANT à PUBLIC sur nos tables, et le schéma app est déjà
-- retiré à PUBLIC (0002), donc app_guest n'y a aucun usage. Seul le schéma guest lui est ouvert, plus bas.
CREATE SCHEMA IF NOT EXISTS guest;
--> statement-breakpoint
REVOKE ALL ON SCHEMA guest FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA guest TO app_guest;
--> statement-breakpoint
-- app_guest ne crée rien dans le schéma guest (pas de CREATE accordé).

-- Erreur UNIFORME : un jeton inconnu, révoqué, mal formé ou NULL lèvent exactement la même erreur (même
-- SQLSTATE GL001, même message), pour que l'invité ne puisse pas distinguer « lien révoqué » de « lien qui
-- n'a jamais existé ». La recherche (token_hash ET revoked_at IS NULL) se fait en une seule requête.

-- Assistant interne : lien actif d'un hachage. Hors des fonctions accordées : ni app_guest ni app_backend n'ont
-- EXECUTE. SECURITY INVOKER : seules les fonctions SECURITY DEFINER ci-dessous l'appellent, donc elle tourne déjà
-- en propriétaire (qui garde EXECUTE malgré le REVOKE PUBLIC, et lit les tables, RLS non forcée) ; appelée en
-- direct par un autre rôle, elle échoue faute de droit, sans élévation. Ne lit jamais token_ciphertext.
-- Réutilisée par les fonctions d'écriture de la tâche 21.
CREATE FUNCTION app.guest_link(p_token_hash text)
  RETURNS TABLE (link_workspace_id uuid, link_list_id uuid, link_user_id uuid)
  LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT l.workspace_id, l.list_id, l.created_by_user_id
    FROM public.shopping_share_links l
   WHERE l.token_hash = p_token_hash AND l.revoked_at IS NULL
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.guest_link(text) FROM PUBLIC;
--> statement-breakpoint

-- Lecture de la liste du lien : un seul objet JSON { name, rev, channel_id, aisle_order, items[] }.
-- Rien d'autre : ni token_hash, ni token_ciphertext, ni created_by_user_id, ni workspace_id, ni list_id.
-- aisle_order : ordre des rayons du créateur du lien (spec : « ordre des rayons du propriétaire »), NULL s'il
-- n'en a pas posé (l'invité retombe sur l'ordre par défaut). workspace_id et list_id viennent du lien.
-- Décision (2026-11-28) : setAisleOrder n'avance PAS rev ; l'invité voit un changement d'ordre des rayons
-- seulement à la prochaine écriture sur la liste (décalage assumé, reprise l.130 du plan tranchée).
CREATE FUNCTION guest.read_list(p_token_hash text) RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_workspace uuid;
  v_list uuid;
  v_user uuid;
  v_result jsonb;
BEGIN
  SELECT g.link_workspace_id, g.link_list_id, g.link_user_id
    INTO v_workspace, v_list, v_user
    FROM app.guest_link(p_token_hash) g;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'lien invalide' USING ERRCODE = 'GL001';
  END IF;

  SELECT jsonb_build_object(
           'name', l.name,
           'rev', l.rev,
           'channel_id', l.channel_id,
           'aisle_order', (
             SELECT to_jsonb(o.aisle_keys) FROM public.shopping_aisle_order o
              WHERE o.workspace_id = v_workspace AND o.user_id = v_user
           ),
           'items', COALESCE((
             SELECT jsonb_agg(
                      jsonb_build_object(
                        'id', i.id, 'label', i.label, 'aisle_key', i.aisle_key,
                        'checked_at', i.checked_at, 'added_by_guest', i.added_by_guest
                      ) ORDER BY i.created_at, i.id)
               FROM public.shopping_items i
              WHERE i.workspace_id = v_workspace AND i.list_id = v_list
           ), '[]'::jsonb)
         )
    INTO v_result
    FROM public.shopping_lists l
   WHERE l.workspace_id = v_workspace AND l.id = v_list;
  IF v_result IS NULL THEN
    RAISE EXCEPTION 'lien invalide' USING ERRCODE = 'GL001';
  END IF;
  RETURN v_result;
END
$$;
--> statement-breakpoint

-- Corrections de rayon mémorisées du créateur du lien : [{ keyword, aisle_key }]. Lues par le SERVEUR
-- seulement, pour classer l'article qu'ajoute l'invité ; jamais renvoyées au navigateur invité (la page n'en
-- expose que le résultat, le rayon choisi).
CREATE FUNCTION guest.read_overrides(p_token_hash text) RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_workspace uuid;
  v_user uuid;
BEGIN
  SELECT g.link_workspace_id, g.link_user_id INTO v_workspace, v_user
    FROM app.guest_link(p_token_hash) g;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'lien invalide' USING ERRCODE = 'GL001';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(
             jsonb_build_object('keyword', o.keyword, 'aisle_key', o.aisle_key)
             ORDER BY o.keyword)
      FROM public.shopping_aisle_overrides o
     WHERE o.workspace_id = v_workspace AND o.user_id = v_user
  ), '[]'::jsonb);
END
$$;
--> statement-breakpoint

-- Droits : proowner = neondb_owner, donc sous le REVOKE par défaut global de 0005 ; REVOKE explicite puis
-- GRANT EXECUTE explicite à app_guest, et à lui seul (gotchas).
REVOKE ALL ON FUNCTION guest.read_list(text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION guest.read_overrides(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION guest.read_list(text) TO app_guest;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION guest.read_overrides(text) TO app_guest;
