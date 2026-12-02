-- To-do Pro (BRAIN-109, spec docs/features/todo-pro/spec.md), migration 0017 : clients, catégories de tâches.
-- Additive (BRAIN-37) : une contrainte unique de plus sur contexts, deux tables neuves, rien d'existant
-- retiré ni modifié ; l'ancien code les ignore. Générée par drizzle-kit, complétée à la main (fin du fichier)
-- pour ce que Drizzle n'exprime pas : triggers updated_at et droits d'app_backend par colonne.
-- Ordre : contrainte de contexts (cible de FK), tables, RLS, clés étrangères, index, policies, triggers, GRANT.
-- name_key : colonne générée STORED, forme prouvée sur la branche test le 2026-12-02 (plan, tâche 1) ;
-- `normalize` s'écrit sans préfixe pg_catalog. (gotcha 0015).
-- Client dans un espace pro : context_kind figé à 'pro' (CHECK, aucun GRANT) et inclus dans la FK vers
-- contexts(workspace_id, id, kind), en NO ACTION : la base refuse un client dans un espace Privé, le passage
-- en Privé d'un espace qui a des clients, et la suppression d'un espace qui a des clients ou des catégories.
-- Aucun DELETE sur les deux tables : ni policy ni GRANT (archivage par archived_at).

ALTER TABLE "contexts" ADD CONSTRAINT "contexts_workspace_id_unique" UNIQUE("workspace_id","id");--> statement-breakpoint
CREATE TABLE "clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"context_id" uuid NOT NULL,
	"context_kind" text DEFAULT 'pro' NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"name_key" text GENERATED ALWAYS AS (lower(regexp_replace(normalize(name, NFD), '[\u0300-\u036f]', '', 'g'))) STORED NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "clients_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "clients_workspace_id_id_context_unique" UNIQUE("workspace_id","id","context_id"),
	CONSTRAINT "clients_workspace_name_key_unique" UNIQUE("workspace_id","name_key"),
	CONSTRAINT "clients_context_kind_check" CHECK ("clients"."context_kind" = 'pro'),
	CONSTRAINT "clients_parent_check" CHECK ("clients"."parent_id" <> "clients"."id"),
	CONSTRAINT "clients_name_check" CHECK (char_length(btrim("clients"."name")) between 1 and 80)
);
--> statement-breakpoint
ALTER TABLE "clients" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "task_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"context_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_key" text GENERATED ALWAYS AS (lower(regexp_replace(normalize(name, NFD), '[\u0300-\u036f]', '', 'g'))) STORED NOT NULL,
	"position" integer NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "task_categories_workspace_id_id_context_unique" UNIQUE("workspace_id","id","context_id"),
	CONSTRAINT "task_categories_workspace_context_name_key_unique" UNIQUE("workspace_id","context_id","name_key"),
	CONSTRAINT "task_categories_name_check" CHECK (char_length(btrim("task_categories"."name")) between 1 and 40),
	CONSTRAINT "task_categories_position_check" CHECK ("task_categories"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "task_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_context_fk" FOREIGN KEY ("workspace_id","context_id","context_kind") REFERENCES "public"."contexts"("workspace_id","id","kind") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_parent_fk" FOREIGN KEY ("workspace_id","parent_id","context_id") REFERENCES "public"."clients"("workspace_id","id","context_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_categories" ADD CONSTRAINT "task_categories_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_categories" ADD CONSTRAINT "task_categories_context_fk" FOREIGN KEY ("workspace_id","context_id") REFERENCES "public"."contexts"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clients_workspace_context_idx" ON "clients" USING btree ("workspace_id","context_id");--> statement-breakpoint
CREATE INDEX "clients_workspace_parent_idx" ON "clients" USING btree ("workspace_id","parent_id");--> statement-breakpoint
CREATE INDEX "task_categories_workspace_context_position_idx" ON "task_categories" USING btree ("workspace_id","context_id","position");--> statement-breakpoint
CREATE POLICY "clients_select" ON "clients" AS PERMISSIVE FOR SELECT TO "app_backend" USING (app.is_workspace_member("clients"."workspace_id"));--> statement-breakpoint
CREATE POLICY "clients_insert" ON "clients" AS PERMISSIVE FOR INSERT TO "app_backend" WITH CHECK (app.is_workspace_member("clients"."workspace_id"));--> statement-breakpoint
CREATE POLICY "clients_update" ON "clients" AS PERMISSIVE FOR UPDATE TO "app_backend" USING (app.is_workspace_member("clients"."workspace_id")) WITH CHECK (app.is_workspace_member("clients"."workspace_id"));--> statement-breakpoint
CREATE POLICY "task_categories_select" ON "task_categories" AS PERMISSIVE FOR SELECT TO "app_backend" USING (app.is_workspace_member("task_categories"."workspace_id"));--> statement-breakpoint
CREATE POLICY "task_categories_insert" ON "task_categories" AS PERMISSIVE FOR INSERT TO "app_backend" WITH CHECK (app.is_workspace_member("task_categories"."workspace_id"));--> statement-breakpoint
CREATE POLICY "task_categories_update" ON "task_categories" AS PERMISSIVE FOR UPDATE TO "app_backend" USING (app.is_workspace_member("task_categories"."workspace_id")) WITH CHECK (app.is_workspace_member("task_categories"."workspace_id"));
--> statement-breakpoint
-- updated_at tenu par la base (fonction de 0005, SECURITY INVOKER, aucun GRANT requis).
CREATE TRIGGER clients_set_updated_at BEFORE UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
--> statement-breakpoint
CREATE TRIGGER task_categories_set_updated_at BEFORE UPDATE ON public.task_categories
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
--> statement-breakpoint

-- Droits d'app_backend, par colonne. Jamais fixés par l'app : id, created_at, updated_at, name_key (générée)
-- et context_kind (défaut figé par CHECK, il ne sert qu'à la FK composite). workspace_id et context_id :
-- posés à la création, jamais modifiés (un client ou une catégorie ne change pas d'espace). DELETE : aucun
-- droit (archivage).
GRANT SELECT ON public.clients TO app_backend;
--> statement-breakpoint
GRANT INSERT (workspace_id, context_id, parent_id, name) ON public.clients TO app_backend;
--> statement-breakpoint
GRANT UPDATE (name, parent_id, archived_at) ON public.clients TO app_backend;
--> statement-breakpoint

GRANT SELECT ON public.task_categories TO app_backend;
--> statement-breakpoint
GRANT INSERT (workspace_id, context_id, name, position) ON public.task_categories TO app_backend;
--> statement-breakpoint
GRANT UPDATE (name, position, archived_at) ON public.task_categories TO app_backend;
