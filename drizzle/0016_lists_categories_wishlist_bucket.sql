-- Listes (BRAIN-10, spec docs/features/listes/spec.md), PR C : catégories, souhaits, bucket list.
-- Additive (BRAIN-37) : trois tables neuves, rien d'existant touché, l'ancien code les ignore. Générée par
-- drizzle-kit, complétée à la main (fin du fichier) pour ce que Drizzle n'exprime pas : triggers
-- updated_at et droits d'app_backend par colonne.
-- Ordre : tables, RLS, clés étrangères, index, policies, triggers, GRANT.
-- Catégorie du bon kind : wishlist_items.kind et bucket_items.kind sont figés par CHECK et entrent dans la
-- FK composite (workspace_id, category_id, kind) vers list_categories ; la base refuse toute catégorie
-- d'un autre workspace ou de l'autre liste. Aucune policy pour un invité.

CREATE TABLE "bucket_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text DEFAULT 'bucket' NOT NULL,
	"title" text NOT NULL,
	"category_id" uuid NOT NULL,
	"due_on" date,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "bucket_items_kind_check" CHECK ("bucket_items"."kind" = 'bucket'),
	CONSTRAINT "bucket_items_title_check" CHECK (char_length(btrim("bucket_items"."title")) between 1 and 120)
);
--> statement-breakpoint
ALTER TABLE "bucket_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "list_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"key" text,
	"name" text,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "list_categories_workspace_kind_key_unique" UNIQUE("workspace_id","kind","key"),
	CONSTRAINT "list_categories_workspace_id_id_kind_unique" UNIQUE("workspace_id","id","kind"),
	CONSTRAINT "list_categories_kind_check" CHECK ("list_categories"."kind" in ('wishlist', 'bucket')),
	CONSTRAINT "list_categories_key_check" CHECK ("list_categories"."key" is null or char_length("list_categories"."key") between 1 and 40),
	CONSTRAINT "list_categories_name_check" CHECK ("list_categories"."name" is null or char_length(btrim("list_categories"."name")) between 1 and 40),
	CONSTRAINT "list_categories_label_check" CHECK ("list_categories"."key" is not null or "list_categories"."name" is not null),
	CONSTRAINT "list_categories_position_check" CHECK ("list_categories"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "list_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "wishlist_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text DEFAULT 'wishlist' NOT NULL,
	"title" text NOT NULL,
	"url" text,
	"image_url" text,
	"price_cents" integer,
	"priority" text DEFAULT 'medium' NOT NULL,
	"category_id" uuid NOT NULL,
	"purchased_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "wishlist_items_kind_check" CHECK ("wishlist_items"."kind" = 'wishlist'),
	CONSTRAINT "wishlist_items_title_check" CHECK (char_length(btrim("wishlist_items"."title")) between 1 and 120),
	CONSTRAINT "wishlist_items_url_check" CHECK ("wishlist_items"."url" is null or (char_length("wishlist_items"."url") <= 2048 and "wishlist_items"."url" like 'https://%')),
	CONSTRAINT "wishlist_items_image_url_check" CHECK ("wishlist_items"."image_url" is null or (char_length("wishlist_items"."image_url") <= 2048 and "wishlist_items"."image_url" like 'https://%')),
	CONSTRAINT "wishlist_items_price_cents_check" CHECK ("wishlist_items"."price_cents" is null or ("wishlist_items"."price_cents" >= 0 and "wishlist_items"."price_cents" <= 100000000)),
	CONSTRAINT "wishlist_items_priority_check" CHECK ("wishlist_items"."priority" in ('high', 'medium', 'someday'))
);
--> statement-breakpoint
ALTER TABLE "wishlist_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bucket_items" ADD CONSTRAINT "bucket_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bucket_items" ADD CONSTRAINT "bucket_items_category_fk" FOREIGN KEY ("workspace_id","category_id","kind") REFERENCES "public"."list_categories"("workspace_id","id","kind") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_categories" ADD CONSTRAINT "list_categories_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_category_fk" FOREIGN KEY ("workspace_id","category_id","kind") REFERENCES "public"."list_categories"("workspace_id","id","kind") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bucket_items_workspace_category_idx" ON "bucket_items" USING btree ("workspace_id","category_id");--> statement-breakpoint
CREATE INDEX "list_categories_workspace_kind_position_idx" ON "list_categories" USING btree ("workspace_id","kind","position");--> statement-breakpoint
CREATE INDEX "wishlist_items_workspace_category_idx" ON "wishlist_items" USING btree ("workspace_id","category_id");--> statement-breakpoint
CREATE POLICY "bucket_items_select" ON "bucket_items" AS PERMISSIVE FOR SELECT TO "app_backend" USING (app.is_workspace_member("bucket_items"."workspace_id"));--> statement-breakpoint
CREATE POLICY "bucket_items_insert" ON "bucket_items" AS PERMISSIVE FOR INSERT TO "app_backend" WITH CHECK (app.is_workspace_member("bucket_items"."workspace_id"));--> statement-breakpoint
CREATE POLICY "bucket_items_update" ON "bucket_items" AS PERMISSIVE FOR UPDATE TO "app_backend" USING (app.is_workspace_member("bucket_items"."workspace_id")) WITH CHECK (app.is_workspace_member("bucket_items"."workspace_id"));--> statement-breakpoint
CREATE POLICY "bucket_items_delete" ON "bucket_items" AS PERMISSIVE FOR DELETE TO "app_backend" USING (app.is_workspace_member("bucket_items"."workspace_id"));--> statement-breakpoint
CREATE POLICY "list_categories_select" ON "list_categories" AS PERMISSIVE FOR SELECT TO "app_backend" USING (app.is_workspace_member("list_categories"."workspace_id"));--> statement-breakpoint
CREATE POLICY "list_categories_insert" ON "list_categories" AS PERMISSIVE FOR INSERT TO "app_backend" WITH CHECK (app.is_workspace_member("list_categories"."workspace_id"));--> statement-breakpoint
CREATE POLICY "list_categories_update" ON "list_categories" AS PERMISSIVE FOR UPDATE TO "app_backend" USING (app.is_workspace_member("list_categories"."workspace_id")) WITH CHECK (app.is_workspace_member("list_categories"."workspace_id"));--> statement-breakpoint
CREATE POLICY "list_categories_delete" ON "list_categories" AS PERMISSIVE FOR DELETE TO "app_backend" USING (app.is_workspace_member("list_categories"."workspace_id") AND "list_categories"."key" IS DISTINCT FROM 'other');--> statement-breakpoint
CREATE POLICY "wishlist_items_select" ON "wishlist_items" AS PERMISSIVE FOR SELECT TO "app_backend" USING (app.is_workspace_member("wishlist_items"."workspace_id"));--> statement-breakpoint
CREATE POLICY "wishlist_items_insert" ON "wishlist_items" AS PERMISSIVE FOR INSERT TO "app_backend" WITH CHECK (app.is_workspace_member("wishlist_items"."workspace_id"));--> statement-breakpoint
CREATE POLICY "wishlist_items_update" ON "wishlist_items" AS PERMISSIVE FOR UPDATE TO "app_backend" USING (app.is_workspace_member("wishlist_items"."workspace_id")) WITH CHECK (app.is_workspace_member("wishlist_items"."workspace_id"));--> statement-breakpoint
CREATE POLICY "wishlist_items_delete" ON "wishlist_items" AS PERMISSIVE FOR DELETE TO "app_backend" USING (app.is_workspace_member("wishlist_items"."workspace_id"));
--> statement-breakpoint
-- updated_at tenu par la base (fonction de 0005, SECURITY INVOKER, aucun GRANT requis).
CREATE TRIGGER list_categories_set_updated_at BEFORE UPDATE ON public.list_categories
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
--> statement-breakpoint
CREATE TRIGGER wishlist_items_set_updated_at BEFORE UPDATE ON public.wishlist_items
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
--> statement-breakpoint
CREATE TRIGGER bucket_items_set_updated_at BEFORE UPDATE ON public.bucket_items
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
--> statement-breakpoint

-- Droits d'app_backend, par colonne. Jamais fixés par l'app : id, created_at, updated_at, et kind (défaut
-- figé par CHECK, il ne sert qu'à la FK composite). workspace_id : posé à la création, jamais modifié.
-- list_categories : key et kind ne changent jamais (une catégorie de base reste identifiable) ; le nom
-- (renommage) et la position se modifient ; la suppression est permise sauf pour « Autre » (clé `other`) :
-- la policy DELETE la refuse (0 ligne, sans erreur), la base tient la règle. La couche module range d'abord
-- les éléments dans « Autre » ; la FK refuse sinon.
GRANT SELECT, DELETE ON public.list_categories TO app_backend;
--> statement-breakpoint
GRANT INSERT (workspace_id, kind, key, name, position) ON public.list_categories TO app_backend;
--> statement-breakpoint
GRANT UPDATE (name, position) ON public.list_categories TO app_backend;
--> statement-breakpoint

GRANT SELECT, DELETE ON public.wishlist_items TO app_backend;
--> statement-breakpoint
GRANT INSERT (workspace_id, title, url, image_url, price_cents, priority, category_id, purchased_at) ON public.wishlist_items TO app_backend;
--> statement-breakpoint
GRANT UPDATE (title, url, image_url, price_cents, priority, category_id, purchased_at) ON public.wishlist_items TO app_backend;
--> statement-breakpoint

GRANT SELECT, DELETE ON public.bucket_items TO app_backend;
--> statement-breakpoint
GRANT INSERT (workspace_id, title, category_id, due_on, done_at) ON public.bucket_items TO app_backend;
--> statement-breakpoint
GRANT UPDATE (title, category_id, due_on, done_at) ON public.bucket_items TO app_backend;
