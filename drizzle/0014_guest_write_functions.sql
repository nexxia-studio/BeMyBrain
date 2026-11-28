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
--   GL006 article introuvable (absent de la liste du lien) ; GL007 niveau d'isolement autre que READ COMMITTED.
-- lock_timeout = 2 s posé sur chaque fonction (SET de fonction, indépendant du pooler) : un verrou tenu trop
-- longtemps échoue en 55P03 au lieu de bloquer une connexion ; l'erreur n'embarque aucune valeur.
-- Débit : compté par liste (articles added_by_guest de la dernière minute). Une liste n'a qu'un lien actif à la
-- fois (index unique 0012) : « par lien » et « par liste » coïncident, et régénérer le lien ne remet pas le
-- compteur à zéro. Aucune colonne ni index ajouté : created_at et added_by_guest existent (0011), le comptage
-- ne porte que sur les lignes d'une liste (plafonnée à 300).
-- Le classement du rayon est fait par le SERVEUR avant l'appel (paramètre p_aisle_key) ; la validité du rayon
-- reste celle du CHECK shopping_items_aisle_key_check (une seule liste de clés, dans la table).

-- Ordre dans les deux fonctions : (1) le lien est résolu une première fois, SEULEMENT pour obtenir la liste à
-- verrouiller ; (2) verrou consultatif de la liste (MÊME clé que l'app, app.shopping_list_lock_key de 0012) AVANT
-- tout comptage, donc avant tout verrou de ligne (ordre des verrous de mutations.ts) ; (3) le lien est RÉSOLU DE
-- NOUVEAU dans l'instruction qui écrit : une révocation validée pendant l'attente du verrou empêche l'écriture
-- (la première résolution n'autorise rien). Un ajout de l'app et un ajout d'invité à 299 articles se sérialisent.
--
-- Libellé : même règle que cleanLabel (src/modules/shopping/mutations.ts), à une réserve près. NFC ; U+00AD
-- retiré ; blancs de JavaScript (\s : U+0009-000D, espace, U+00A0, U+1680, U+2000-200A, U+2028, U+2029, U+202F,
-- U+205F, U+3000, U+FEFF) réduits à une espace, bords retirés ; REFUS (GL005) d'un caractère de contrôle
-- (U+0001-001F, U+007F-009F) ou de format invisible (U+200B, U+200C, U+200E, U+200F, U+202A-202E, U+2060-206F,
-- U+061C, U+180E, U+FFF9-FFFB, et le reste de la catégorie Cf : U+0600-0605, U+06DD, U+070F, U+08E2, U+110BD,
-- U+110CD, U+1BCA0-1BCA3, U+1D173-1D17A, U+E0000-E007F tags compris) ; U+200D (ZWJ) passe : il est légitime entre deux pictogrammes et seul le serveur
-- sait le vérifier (\p{Extended_Pictographic}) ; un libellé fait seulement de U+200D et U+FE0F est refusé. Les
-- classes sont énumérées, jamais [[:cntrl:]] ni \s (ils dépendent de la locale de la base). Le reste de
-- cleanLabel (au moins un caractère visible) reste côté serveur seul.
CREATE FUNCTION guest.add_item(p_token_hash pg_catalog.text, p_label pg_catalog.text, p_aisle_key pg_catalog.text)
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
  v_label := pg_catalog.regexp_replace(pg_catalog.normalize(p_label, NFC), '­', '', 'g');
  v_label := pg_catalog.btrim(pg_catalog.regexp_replace(
    v_label, '[\u0009-\u000d    -     　﻿]+', ' ', 'g'));
  IF pg_catalog.char_length(v_label) = 0
     OR v_label ~ '[\u0001-\u001f\u007f-\u009f؜᠎​‌‎‏‪-‮⁠-⁯￹-￻]'
     OR v_label ~ '[\u0600-\u0605\u06dd\u070f\u08e2\U000110bd\U000110cd\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e007f]'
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
--> statement-breakpoint

-- Coche ou décoche un article de la liste du lien (aucun autre champ modifiable). Cocher un article déjà coché
-- garde sa date, comme checkItem de l'app ; `rev` avance dans tous les cas (même choix que l'app).
-- Le lien est résolu dans l'UPDATE (FROM app.guest_link) : aucune ligne = GL001 si le lien ne répond plus,
-- GL006 s'il répond et que l'article n'est pas dans sa liste.
CREATE FUNCTION guest.set_checked(p_token_hash pg_catalog.text, p_item_id pg_catalog.uuid, p_checked pg_catalog.bool)
  RETURNS pg_catalog.jsonb
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s'
AS $$
DECLARE
  v_workspace pg_catalog.uuid;
  v_list pg_catalog.uuid;
  v_locked_list pg_catalog.uuid;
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

  IF p_checked IS NULL THEN
    RAISE EXCEPTION 'paramètre invalide' USING ERRCODE = 'GL005';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(app.shopping_list_lock_key(v_locked_list));

  -- L'article doit appartenir à la liste ET au workspace du lien relu sous le verrou (item_id NULL : aucune ligne).
  UPDATE public.shopping_items i
     SET checked_at = CASE WHEN p_checked THEN coalesce(i.checked_at, pg_catalog.now()) ELSE NULL END
    FROM app.guest_link(p_token_hash) g
   WHERE i.workspace_id = g.link_workspace_id AND i.list_id = g.link_list_id AND i.id = p_item_id
  RETURNING i.id, i.workspace_id, i.list_id INTO v_id, v_workspace, v_list;
  IF NOT FOUND THEN
    PERFORM 1 FROM app.guest_link(p_token_hash) g;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'lien invalide' USING ERRCODE = 'GL001';
    END IF;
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

--> statement-breakpoint

-- Fonctions de déclencheur atteignables depuis les DEFINER d'invité (UPDATE de shopping_items et de
-- shopping_lists, tournées sous le propriétaire) : search_path = pg_catalog, pg_temp (pg_temp en DERNIER), au lieu
-- de '' qui laissait pg_temp passer en premier pour les types. Corps, signature, SECURITY INVOKER, droits
-- (REVOKE PUBLIC, aucun GRANT) repris à l'identique de 0005 et 0011 (rotate_shopping_channel, de 0012 non appliquée, est corrigée en place) ; CREATE OR REPLACE garde propriétaire et ACL.
CREATE OR REPLACE FUNCTION app.set_updated_at() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.guard_shopping_rev() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.rev IS DISTINCT FROM OLD.rev AND NEW.rev IS DISTINCT FROM OLD.rev + 1 THEN
    RAISE EXCEPTION 'shopping_lists.rev ne peut qu''avancer de 1' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
