-- To-do Pro (BRAIN-109, spec docs/features/todo-pro/spec.md), migration 0018 : client et catégorie d'une tâche.
-- Additive (BRAIN-37) : deux colonnes nullables, deux FK, deux CHECK, deux index ; l'ancien code ne les écrit
-- ni ne les lit, ses INSERT et UPDATE passent tels quels. Générée par drizzle-kit, complétée à la main (fin du
-- fichier) pour ce que Drizzle n'exprime pas : GRANT par colonne d'app_backend. Suppose 0017.
-- FK composites sur (workspace_id, …, context_id) : la base refuse un client ou une catégorie d'un autre espace
-- ou d'un autre workspace. Le MATCH SIMPLE ne vérifie rien si context_id est NULL : les deux CHECK ferment ce trou.
-- Effet voulu : supprimer un espace qui a des clients ou des catégories est refusé par le NO ACTION de 0017 ;
-- les deux CHECK sont une seconde barrière (le SET NULL de context_id de tasks_context_fk les violerait pour
-- une tâche liée). Le SQLSTATE exact du refus n'est pas garanti.

ALTER TABLE "tasks" ADD COLUMN "client_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_client_fk" FOREIGN KEY ("workspace_id","client_id","context_id") REFERENCES "public"."clients"("workspace_id","id","context_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_category_fk" FOREIGN KEY ("workspace_id","category_id","context_id") REFERENCES "public"."task_categories"("workspace_id","id","context_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_workspace_client_idx" ON "tasks" USING btree ("workspace_id","client_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "tasks_workspace_category_idx" ON "tasks" USING btree ("workspace_id","category_id") WHERE deleted_at is null;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_client_context_check" CHECK ("tasks"."client_id" is null or "tasks"."context_id" is not null);--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_category_context_check" CHECK ("tasks"."category_id" is null or "tasks"."context_id" is not null);
--> statement-breakpoint

-- Droits d'app_backend sur les deux colonnes (les droits de colonne de 0006 et 0008 ne les couvrent pas).
GRANT INSERT (client_id, category_id) ON public.tasks TO app_backend;
--> statement-breakpoint
GRANT UPDATE (client_id, category_id) ON public.tasks TO app_backend;
