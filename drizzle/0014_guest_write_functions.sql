-- Écritures de l'invité (BRAIN-9, PR B, tâche 21) : guest.add_item et guest.set_checked.
-- Additive : deux fonctions, aucune table ni colonne touchée, l'ancien code les ignore. 0013 n'est pas modifiée.
-- Écrite à la main (drizzle-kit generate --custom). Mêmes règles que 0013 : SECURITY DEFINER,
-- SET search_path = pg_catalog, pg_temp (pg_temp en DERNIER), TOUS les types qualifiés pg_catalog.*, REVOKE
-- PUBLIC, GRANT EXECUTE à app_guest seul. workspace_id et list_id viennent du lien (app.guest_link), jamais des
-- paramètres. Aucun droit de suppression, de renommage ni de vidage n'est accordé à app_guest.
--
-- Erreurs (SQLSTATE dédiés, messages fixes, jamais de valeur) :
--   GL001 lien invalide (inconnu, révoqué, mal formé, NULL : une seule erreur) ; GL002 libellé trop long ;
--   GL003 liste pleine (300 articles) ; GL004 trop d'ajouts (30 par minute) ; GL005 paramètre invalide ;
--   GL006 article introuvable (absent de la liste du lien).
-- Débit : compté par liste (articles added_by_guest de la dernière minute). Une liste n'a qu'un lien actif à la
-- fois (index unique 0012) : « par lien » et « par liste » coïncident, et régénérer le lien ne remet pas le
-- compteur à zéro. Aucune colonne ni index ajouté : created_at et added_by_guest existent (0011), le comptage
-- ne porte que sur les lignes d'une liste (plafonnée à 300).
-- Le classement du rayon est fait par le SERVEUR avant l'appel (paramètre p_aisle_key) ; la validité du rayon
-- reste celle du CHECK shopping_items_aisle_key_check (une seule liste de clés, dans la table).

-- Ajout : verrou consultatif de la liste (MÊME clé que l'app, app.shopping_list_lock_key de 0012) AVANT de
-- compter, donc avant tout verrou de ligne (ordre des verrous de mutations.ts) ; un ajout de l'app et un ajout
-- d'invité à 299 articles se sérialisent et n'en laissent passer qu'un.
CREATE FUNCTION guest.add_item(p_token_hash pg_catalog.text, p_label pg_catalog.text, p_aisle_key pg_catalog.text)
  RETURNS pg_catalog.jsonb
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_workspace pg_catalog.uuid;
  v_list pg_catalog.uuid;
  v_label pg_catalog.text;
  v_count pg_catalog.int8;
  v_id pg_catalog.uuid;
  v_rev pg_catalog.int8;
BEGIN
  SELECT g.link_workspace_id, g.link_list_id INTO v_workspace, v_list
    FROM app.guest_link(p_token_hash) g;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'lien invalide' USING ERRCODE = 'GL001';
  END IF;

  IF p_label IS NULL OR p_aisle_key IS NULL THEN
    RAISE EXCEPTION 'paramètre invalide' USING ERRCODE = 'GL005';
  END IF;
  -- NFC, blancs réduits, bords retirés (le serveur l'a déjà fait ; défense en profondeur).
  v_label := pg_catalog.btrim(pg_catalog.regexp_replace(normalize(p_label, NFC), '\s+', ' ', 'g'));
  IF pg_catalog.char_length(v_label) = 0 THEN
    RAISE EXCEPTION 'paramètre invalide' USING ERRCODE = 'GL005';
  END IF;
  IF pg_catalog.char_length(v_label) > 80 THEN
    RAISE EXCEPTION 'libellé trop long' USING ERRCODE = 'GL002';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(app.shopping_list_lock_key(v_list));

  SELECT pg_catalog.count(*) INTO v_count
    FROM public.shopping_items i
   WHERE i.workspace_id = v_workspace AND i.list_id = v_list;
  IF v_count >= 300 THEN
    RAISE EXCEPTION 'liste pleine' USING ERRCODE = 'GL003';
  END IF;

  SELECT pg_catalog.count(*) INTO v_count
    FROM public.shopping_items i
   WHERE i.workspace_id = v_workspace AND i.list_id = v_list AND i.added_by_guest
     AND i.created_at > pg_catalog.now() - '1 minute'::pg_catalog.interval;
  IF v_count >= 30 THEN
    RAISE EXCEPTION 'trop d''ajouts' USING ERRCODE = 'GL004';
  END IF;

  BEGIN
    INSERT INTO public.shopping_items (workspace_id, list_id, label, aisle_key, added_by_guest)
    VALUES (v_workspace, v_list, v_label, p_aisle_key, true)
    RETURNING id INTO v_id;
  EXCEPTION WHEN check_violation THEN
    -- Rayon inconnu : message fixe, sans la ligne refusée.
    RAISE EXCEPTION 'paramètre invalide' USING ERRCODE = 'GL005';
  END;

  UPDATE public.shopping_lists l SET rev = l.rev + 1
   WHERE l.workspace_id = v_workspace AND l.id = v_list
  RETURNING l.rev INTO v_rev;

  RETURN pg_catalog.jsonb_build_object('id', v_id, 'label', v_label, 'aisle_key', p_aisle_key, 'rev', v_rev);
END
$$;
--> statement-breakpoint

-- Coche ou décoche un article de la liste du lien (aucun autre champ modifiable). Cocher un article déjà coché
-- garde sa date, comme checkItem de l'app ; `rev` avance dans tous les cas (même choix que l'app).
CREATE FUNCTION guest.set_checked(p_token_hash pg_catalog.text, p_item_id pg_catalog.uuid, p_checked pg_catalog.bool)
  RETURNS pg_catalog.jsonb
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_workspace pg_catalog.uuid;
  v_list pg_catalog.uuid;
  v_id pg_catalog.uuid;
  v_rev pg_catalog.int8;
BEGIN
  SELECT g.link_workspace_id, g.link_list_id INTO v_workspace, v_list
    FROM app.guest_link(p_token_hash) g;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'lien invalide' USING ERRCODE = 'GL001';
  END IF;

  IF p_checked IS NULL THEN
    RAISE EXCEPTION 'paramètre invalide' USING ERRCODE = 'GL005';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(app.shopping_list_lock_key(v_list));

  -- L'article doit appartenir à la liste ET au workspace du lien (item_id NULL : aucune ligne).
  UPDATE public.shopping_items i
     SET checked_at = CASE WHEN p_checked THEN coalesce(i.checked_at, pg_catalog.now()) ELSE NULL END
   WHERE i.workspace_id = v_workspace AND i.list_id = v_list AND i.id = p_item_id
  RETURNING i.id INTO v_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'article introuvable' USING ERRCODE = 'GL006';
  END IF;

  UPDATE public.shopping_lists l SET rev = l.rev + 1
   WHERE l.workspace_id = v_workspace AND l.id = v_list
  RETURNING l.rev INTO v_rev;

  RETURN pg_catalog.jsonb_build_object('rev', v_rev);
END
$$;
--> statement-breakpoint

-- Droits : REVOKE explicite puis GRANT EXECUTE explicite à app_guest, et à lui seul (gotchas).
REVOKE ALL ON FUNCTION guest.add_item(pg_catalog.text, pg_catalog.text, pg_catalog.text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION guest.set_checked(pg_catalog.text, pg_catalog.uuid, pg_catalog.bool) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION guest.add_item(pg_catalog.text, pg_catalog.text, pg_catalog.text) TO app_guest;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION guest.set_checked(pg_catalog.text, pg_catalog.uuid, pg_catalog.bool) TO app_guest;
