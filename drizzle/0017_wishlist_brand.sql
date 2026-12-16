ALTER TABLE "wishlist_items" ADD COLUMN "brand" text;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_brand_check" CHECK ("wishlist_items"."brand" is null or (char_length("wishlist_items"."brand") <= 60 and char_length(btrim("wishlist_items"."brand")) >= 1));--> statement-breakpoint
GRANT INSERT ("brand"), UPDATE ("brand") ON "wishlist_items" TO app_backend;
