import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  foreignKey,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { appBackend, contexts, workspaces } from "./core";

// Clients et catégories par espace (spec docs/features/todo-pro/spec.md, migration drizzle/0017). Complété à la
// main dans 0017 (Drizzle ne l'exprime pas) : triggers updated_at, GRANT par colonne d'app_backend. Aucun
// DELETE (ni policy ni GRANT) : archivage par archived_at. Toute FK vers une ligne métier est composite avec
// workspace_id.
//
// Client dans un espace pro : `context_kind` est figé à 'pro' (CHECK, aucun GRANT) et entre dans la FK
// (workspace_id, context_id, context_kind) vers contexts : la base refuse un client dans un espace Privé, et
// refuse de passer en Privé un espace qui a des clients (NO ACTION).
//
// name_key : minuscules sans accents, calculée par la base (forme prouvée sur `test`, tâche 1) ; même résultat
// que `nameKey` de src/modules/core/name-key.ts.

const isMember = (workspaceId: AnyPgColumn) =>
  sql`app.is_workspace_member(${workspaceId})`;

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
};

// `\\u` : on garde la barre oblique dans le SQL, que la regex de Postgres lit comme U+0300 et U+036F (jamais le caractère lui-même dans la source).
const NAME_KEY = sql`lower(regexp_replace(normalize(name, NFD), '[\\u0300-\\u036f]', '', 'g'))`;

export const clients = pgTable(
  "clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    contextId: uuid("context_id").notNull(),
    // Figé à 'pro' (CHECK), jamais posé par l'app : sert à la FK composite vers l'espace.
    contextKind: text("context_kind").notNull().default("pro"),
    parentId: uuid("parent_id"),
    name: text("name").notNull(),
    nameKey: text("name_key").notNull().generatedAlwaysAs(NAME_KEY),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    // Cibles des FK composites (clients.parent_id, tasks.client_id). La première sert aussi d'index à la FK
    // workspace_id.
    unique("clients_workspace_id_id_unique").on(t.workspaceId, t.id),
    unique("clients_workspace_id_id_context_unique").on(
      t.workspaceId,
      t.id,
      t.contextId,
    ),
    // Nom unique dans le workspace, tous espaces confondus, sans casse ni accents.
    unique("clients_workspace_name_key_unique").on(t.workspaceId, t.nameKey),
    // Espace du même workspace, côté pro (NO ACTION : pas de suppression ni de passage en Privé).
    foreignKey({
      name: "clients_context_fk",
      columns: [t.workspaceId, t.contextId, t.contextKind],
      foreignColumns: [contexts.workspaceId, contexts.id, contexts.kind],
    }),
    // Une marque est dans l'espace de son parent.
    foreignKey({
      name: "clients_parent_fk",
      columns: [t.workspaceId, t.parentId, t.contextId],
      foreignColumns: [t.workspaceId, t.id, t.contextId],
    }),
    index("clients_workspace_context_idx").on(t.workspaceId, t.contextId),
    index("clients_workspace_parent_idx").on(t.workspaceId, t.parentId),
    check("clients_context_kind_check", sql`${t.contextKind} = 'pro'`),
    check("clients_parent_check", sql`${t.parentId} <> ${t.id}`),
    check(
      "clients_name_check",
      sql`char_length(btrim(${t.name})) between 1 and 80`,
    ),
    pgPolicy("clients_select", {
      for: "select",
      to: appBackend,
      using: isMember(t.workspaceId),
    }),
    pgPolicy("clients_insert", {
      for: "insert",
      to: appBackend,
      withCheck: isMember(t.workspaceId),
    }),
    pgPolicy("clients_update", {
      for: "update",
      to: appBackend,
      using: isMember(t.workspaceId),
      withCheck: isMember(t.workspaceId),
    }),
  ],
).enableRLS();

export const taskCategories = pgTable(
  "task_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    contextId: uuid("context_id").notNull(),
    name: text("name").notNull(),
    nameKey: text("name_key").notNull().generatedAlwaysAs(NAME_KEY),
    position: integer("position").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    // Cible de la FK composite de tasks.category_id.
    unique("task_categories_workspace_id_id_context_unique").on(
      t.workspaceId,
      t.id,
      t.contextId,
    ),
    // « SEO » peut exister dans Nexxia et dans Trustup. Sert aussi d'index à la FK de l'espace.
    unique("task_categories_workspace_context_name_key_unique").on(
      t.workspaceId,
      t.contextId,
      t.nameKey,
    ),
    foreignKey({
      name: "task_categories_context_fk",
      columns: [t.workspaceId, t.contextId],
      foreignColumns: [contexts.workspaceId, contexts.id],
    }),
    index("task_categories_workspace_context_position_idx").on(
      t.workspaceId,
      t.contextId,
      t.position,
    ),
    check(
      "task_categories_name_check",
      sql`char_length(btrim(${t.name})) between 1 and 40`,
    ),
    check("task_categories_position_check", sql`${t.position} >= 0`),
    pgPolicy("task_categories_select", {
      for: "select",
      to: appBackend,
      using: isMember(t.workspaceId),
    }),
    pgPolicy("task_categories_insert", {
      for: "insert",
      to: appBackend,
      withCheck: isMember(t.workspaceId),
    }),
    pgPolicy("task_categories_update", {
      for: "update",
      to: appBackend,
      using: isMember(t.workspaceId),
      withCheck: isMember(t.workspaceId),
    }),
  ],
).enableRLS();
