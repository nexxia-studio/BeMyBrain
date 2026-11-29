-- Correctif de 0014 (BRAIN-9, PR B) : guest.add_item échouait en 42703 (« column "nfc" does not exist »).
-- Cause : `pg_catalog.normalize(x, NFC)` ne s'analyse pas avec le préfixe de schéma ; NFC y est lu comme une
-- colonne. La forme à mot-clé `normalize(x, NFC)` se résout dans le noyau (pg_catalog), sans passer par le
-- search_path : rien à détourner via pg_temp. Découvert par la CI éphémère (0014 n'avait jamais été jouée
-- avec un lien réel). 0014 est figée (déjà appliquée sur dev) : correction additive.
-- Additive : une seule fonction redéfinie (CREATE OR REPLACE : signature, SECURITY DEFINER, search_path, droits
-- et GRANT EXECUTE à app_guest inchangés) ; seule la ligne de normalisation du libellé change. L'ancien code,
-- qui ne connaît pas cette fonction, n'est pas touché.
CREATE OR REPLACE FUNCTION guest.add_item(p_token_hash pg_catalog.text, p_label pg_catalog.text, p_aisle_key pg_catalog.text)
  RETURNS pg_catalog.jsonb
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s'
AS $$
DECLARE
  v_workspace pg_catalog.uuid;
  v_list pg_catalog.uuid;
  v_locked_list pg_catalog.uuid;
  v_label pg_catalog.text;
  v_count pg_catalog.int8;
  v_id pg_catalog.uuid;
  v_rev pg_catalog.int8;
BEGIN
  -- Seul READ COMMITTED est admis : à un niveau supérieur, l'instantané pris avant le verrou rendrait les
  -- comptages (300 articles, 30 par minute) et la lecture du lien périmés malgré la sérialisation.
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'niveau d''isolement non admis' USING ERRCODE = 'GL007';
  END IF;

  SELECT g.link_list_id INTO v_locked_list FROM app.guest_link(p_token_hash) g;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'lien invalide' USING ERRCODE = 'GL001';
  END IF;

  IF p_label IS NULL OR p_aisle_key IS NULL THEN
    RAISE EXCEPTION 'paramètre invalide' USING ERRCODE = 'GL005';
  END IF;
  v_label := pg_catalog.regexp_replace(normalize(p_label, NFC), '­', '', 'g');
  v_label := pg_catalog.btrim(pg_catalog.regexp_replace(
    v_label, '[\u0009-\u000d    -     　﻿]+', ' ', 'g'));
  IF pg_catalog.char_length(v_label) = 0
     OR v_label ~ '[\u0001-\u001f\u007f-\u009f؜᠎​‌‎‏‪-‮⁠-⁯￹-￻]'
     OR v_label ~ '[\u0600-\u0605\u06dd\u070f\u0890\u0891\u08e2\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e007f]'
     OR v_label ~ '^[‍️]+$' THEN
    RAISE EXCEPTION 'paramètre invalide' USING ERRCODE = 'GL005';
  END IF;
  IF pg_catalog.char_length(v_label) > 80 THEN
    RAISE EXCEPTION 'libellé trop long' USING ERRCODE = 'GL002';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(app.shopping_list_lock_key(v_locked_list));

  -- Lien relu SOUS le verrou : workspace et liste de tout ce qui suit viennent de cette lecture.
  SELECT g.link_workspace_id, g.link_list_id INTO v_workspace, v_list
    FROM app.guest_link(p_token_hash) g;
  IF NOT FOUND OR v_list IS DISTINCT FROM v_locked_list THEN
    RAISE EXCEPTION 'lien invalide' USING ERRCODE = 'GL001';
  END IF;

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

  -- Le lien est résolu dans l'INSERT lui-même : zéro ligne (révoqué entre-temps) = rien d'écrit.
  BEGIN
    INSERT INTO public.shopping_items (workspace_id, list_id, label, aisle_key, added_by_guest)
    SELECT g.link_workspace_id, g.link_list_id, v_label, p_aisle_key, true
      FROM app.guest_link(p_token_hash) g
    RETURNING id INTO v_id;
  EXCEPTION WHEN check_violation THEN
    -- Rayon inconnu : message fixe, sans la ligne refusée.
    RAISE EXCEPTION 'paramètre invalide' USING ERRCODE = 'GL005';
  END;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'lien invalide' USING ERRCODE = 'GL001';
  END IF;

  UPDATE public.shopping_lists l SET rev = l.rev + 1
   WHERE l.workspace_id = v_workspace AND l.id = v_list
  RETURNING l.rev INTO v_rev;

  RETURN pg_catalog.jsonb_build_object('id', v_id, 'label', v_label, 'aisle_key', p_aisle_key, 'rev', v_rev);
END
$$;
