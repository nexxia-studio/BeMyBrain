import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  date,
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

import { appBackend, workspaces } from "./core";

// Wishlist et Bucket List (spec docs/features/listes/spec.md, PR C, migration drizzle/0016). Complété à la
// main dans 0016 (Drizzle ne l'exprime pas) : triggers updated_at, GRANT par colonne d'app_backend.
// Toute FK vers une ligne métier est composite avec workspace_id. Aucune policy pour un invité.
//
// Catégorie du bon `kind` : chaque table d'éléments porte une colonne `kind` figée par un CHECK
// (wishlist_items = 'wishlist', bucket_items = 'bucket') et la FK composite (workspace_id, category_id,
// kind) vise list_categories(workspace_id, id, kind) : la base refuse un souhait rangé dans une catégorie
// de la bucket list (et l'inverse). `kind` a un défaut et aucun GRANT : l'app ne le pose jamais.

const isMember = (workspaceId: AnyPgColumn) =>
  sql`app.is_workspace_member(${workspaceId})`;

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
};

// Jeu de catégories par workspace et par liste. Catégorie de base : `key` posée (clé de traduction),
// `name` NULL tant qu'elle n'est pas renommée ; catégorie d'Antoine : `name` posé, `key` NULL.
export const listCategories = pgTable(
  "list_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    kind: text("kind").notNull(),
    key: text("key"),
    name: text("name"),
    position: integer("position").notNull(),
    ...timestamps,
  },
  (t) => [
    // Une catégorie de base par (workspace, kind, clé) ; les clés NULL (catégories d'Antoine) ne se
    // heurtent pas. Sert aussi d'index à la FK workspace_id.
    unique("list_categories_workspace_kind_key_unique").on(
      t.workspaceId,
      t.kind,
      t.key,
    ),
    // Cible des FK composites des deux tables d'éléments.
    unique("list_categories_workspace_id_id_kind_unique").on(
      t.workspaceId,
      t.id,
      t.kind,
    ),
    index("list_categories_workspace_kind_position_idx").on(
      t.workspaceId,
      t.kind,
      t.position,
    ),
    check(
      "list_categories_kind_check",
      sql`${t.kind} in ('wishlist', 'bucket')`,
    ),
    check(
      "list_categories_key_check",
      sql`${t.key} is null or char_length(${t.key}) between 1 and 40`,
    ),
    check(
      "list_categories_name_check",
      sql`${t.name} is null or char_length(btrim(${t.name})) between 1 and 40`,
    ),
    // Ni clé ni nom : une catégorie sans libellé.
    check(
      "list_categories_label_check",
      sql`${t.key} is not null or ${t.name} is not null`,
    ),
    check("list_categories_position_check", sql`${t.position} >= 0`),
    pgPolicy("list_categories_select", {
      for: "select",
      to: appBackend,
      using: isMember(t.workspaceId),
    }),
    pgPolicy("list_categories_insert", {
      for: "insert",
      to: appBackend,
      withCheck: isMember(t.workspaceId),
    }),
    pgPolicy("list_categories_update", {
      for: "update",
      to: appBackend,
      using: isMember(t.workspaceId),
      withCheck: isMember(t.workspaceId),
    }),
    pgPolicy("list_categories_delete", {
      for: "delete",
      to: appBackend,
      using: sql`${isMember(t.workspaceId)} AND ${t.key} IS DISTINCT FROM 'other'`,
    }),
  ],
).enableRLS();

export const wishlistItems = pgTable(
  "wishlist_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    // Figé à 'wishlist' (CHECK), jamais posé par l'app : sert à la FK composite vers la catégorie.
    kind: text("kind").notNull().default("wishlist"),
    title: text("title").notNull(),
    url: text("url"),
    imageUrl: text("image_url"),
    priceCents: integer("price_cents"),
    brand: text("brand"),
    priority: text("priority").notNull().default("medium"),
    categoryId: uuid("category_id").notNull(),
    purchasedAt: timestamp("purchased_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "wishlist_items_category_fk",
      columns: [t.workspaceId, t.categoryId, t.kind],
      foreignColumns: [
        listCategories.workspaceId,
        listCategories.id,
        listCategories.kind,
      ],
    }),
    // Sert aussi d'index à la FK composite et à la FK workspace_id.
    index("wishlist_items_workspace_category_idx").on(
      t.workspaceId,
      t.categoryId,
    ),
    check("wishlist_items_kind_check", sql`${t.kind} = 'wishlist'`),
    check(
      "wishlist_items_title_check",
      sql`char_length(btrim(${t.title})) between 1 and 120`,
    ),
    // https seulement (aucun javascript: ni data: en href ou en src), 2048 caractères au plus.
    check(
      "wishlist_items_url_check",
      sql`${t.url} is null or (char_length(${t.url}) <= 2048 and ${t.url} like 'https://%')`,
    ),
    check(
      "wishlist_items_image_url_check",
      sql`${t.imageUrl} is null or (char_length(${t.imageUrl}) <= 2048 and ${t.imageUrl} like 'https://%')`,
    ),
    check(
      "wishlist_items_price_cents_check",
      sql`${t.priceCents} is null or (${t.priceCents} >= 0 and ${t.priceCents} <= 100000000)`,
    ),
    check(
      "wishlist_items_brand_check",
      sql`${t.brand} is null or (char_length(${t.brand}) <= 60 and char_length(btrim(${t.brand})) >= 1)`,
    ),
    check(
      "wishlist_items_priority_check",
      sql`${t.priority} in ('high', 'medium', 'someday')`,
    ),
    pgPolicy("wishlist_items_select", {
      for: "select",
      to: appBackend,
      using: isMember(t.workspaceId),
    }),
    pgPolicy("wishlist_items_insert", {
      for: "insert",
      to: appBackend,
      withCheck: isMember(t.workspaceId),
    }),
    pgPolicy("wishlist_items_update", {
      for: "update",
      to: appBackend,
      using: isMember(t.workspaceId),
      withCheck: isMember(t.workspaceId),
    }),
    pgPolicy("wishlist_items_delete", {
      for: "delete",
      to: appBackend,
      using: isMember(t.workspaceId),
    }),
  ],
).enableRLS();

export const bucketItems = pgTable(
  "bucket_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    // Figé à 'bucket' (CHECK), jamais posé par l'app : sert à la FK composite vers la catégorie.
    kind: text("kind").notNull().default("bucket"),
    title: text("title").notNull(),
    categoryId: uuid("category_id").notNull(),
    dueOn: date("due_on", { mode: "string" }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "bucket_items_category_fk",
      columns: [t.workspaceId, t.categoryId, t.kind],
      foreignColumns: [
        listCategories.workspaceId,
        listCategories.id,
        listCategories.kind,
      ],
    }),
    index("bucket_items_workspace_category_idx").on(
      t.workspaceId,
      t.categoryId,
    ),
    check("bucket_items_kind_check", sql`${t.kind} = 'bucket'`),
    check(
      "bucket_items_title_check",
      sql`char_length(btrim(${t.title})) between 1 and 120`,
    ),
    pgPolicy("bucket_items_select", {
      for: "select",
      to: appBackend,
      using: isMember(t.workspaceId),
    }),
    pgPolicy("bucket_items_insert", {
      for: "insert",
      to: appBackend,
      withCheck: isMember(t.workspaceId),
    }),
    pgPolicy("bucket_items_update", {
      for: "update",
      to: appBackend,
      using: isMember(t.workspaceId),
      withCheck: isMember(t.workspaceId),
    }),
    pgPolicy("bucket_items_delete", {
      for: "delete",
      to: appBackend,
      using: isMember(t.workspaceId),
    }),
  ],
).enableRLS();
