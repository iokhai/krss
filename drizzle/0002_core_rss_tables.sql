CREATE TYPE "public"."category_kind" AS ENUM('normal', 'dynamic_opml');--> statement-breakpoint
CREATE TYPE "public"."feed_kind" AS ENUM('rss', 'rss_forced', 'html_xpath', 'xml_xpath', 'json_xpath', 'json_feed', 'json_dotnotation', 'html_xpath_json_dotnotation');--> statement-breakpoint
CREATE TYPE "public"."feed_visibility" AS ENUM('important', 'main_stream', 'category', 'feed', 'hidden');--> statement-breakpoint
CREATE TYPE "public"."rule_scope" AS ENUM('global', 'category', 'feed');--> statement-breakpoint
CREATE TABLE "categories" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "categories_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"name" text NOT NULL,
	"kind" "category_kind" DEFAULT 'normal' NOT NULL,
	"opml_url" text,
	"last_fetched_at" timestamp with time zone,
	"error_since" timestamp with time zone,
	"last_error" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entries" (
	"id" bigint PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"feed_id" integer NOT NULL,
	"guid" text NOT NULL,
	"title" text NOT NULL,
	"authors" text[] DEFAULT '{}'::text[] NOT NULL,
	"content_html" text DEFAULT '' NOT NULL,
	"content_text" text DEFAULT '' NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"link" text DEFAULT '' NOT NULL,
	"thumbnail_url" text,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"content_modified_at" timestamp with time zone,
	"user_modified_at" timestamp with time zone,
	"content_hash" text NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"is_favorite" boolean DEFAULT false NOT NULL,
	"article_tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"enclosures" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple', coalesce("entries"."title", '')), 'A') || setweight(to_tsvector('simple', coalesce("entries"."content_text", '')), 'C')) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entry_labels" (
	"label_id" integer NOT NULL,
	"entry_id" bigint NOT NULL,
	CONSTRAINT "entry_labels_label_id_entry_id_pk" PRIMARY KEY("label_id","entry_id")
);
--> statement-breakpoint
CREATE TABLE "favicons" (
	"hash" text PRIMARY KEY NOT NULL,
	"mime_type" text NOT NULL,
	"data" "bytea" NOT NULL,
	"source_url" text,
	"etag" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feeds" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "feeds_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"category_id" integer,
	"url" text NOT NULL,
	"kind" "feed_kind" DEFAULT 'rss' NOT NULL,
	"visibility" "feed_visibility" DEFAULT 'main_stream' NOT NULL,
	"name" text NOT NULL,
	"website" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"favicon_hash" text,
	"custom_favicon_hash" text,
	"ttl_seconds" integer DEFAULT 0 NOT NULL,
	"muted" boolean DEFAULT false NOT NULL,
	"path_entries" text,
	"http_auth" text,
	"scraper_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"http_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"policy_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"etag" text,
	"last_modified_header" text,
	"last_fetched_at" timestamp with time zone,
	"next_fetch_at" timestamp with time zone DEFAULT now() NOT NULL,
	"error_since" timestamp with time zone,
	"consecutive_errors" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "filter_rules" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "filter_rules_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"scope" "rule_scope" DEFAULT 'global' NOT NULL,
	"category_id" integer,
	"feed_id" integer,
	"search_query" text NOT NULL,
	"actions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "host_rate_limits" (
	"rate_key" text PRIMARY KEY NOT NULL,
	"retry_until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "labels" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "labels_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"name" "citext" NOT NULL,
	"color" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_queries" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "saved_queries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"image_url" text DEFAULT '' NOT NULL,
	"scope" text DEFAULT 'a' NOT NULL,
	"search_query" text DEFAULT '' NOT NULL,
	"state_filter" text DEFAULT 'all' NOT NULL,
	"sort_by" text DEFAULT 'id' NOT NULL,
	"sort_order" text DEFAULT 'DESC' NOT NULL,
	"share_token" text,
	"share_rss" boolean DEFAULT false NOT NULL,
	"share_opml" boolean DEFAULT false NOT NULL,
	"include_user_labels" boolean DEFAULT false NOT NULL,
	"exclude_article_tags" boolean DEFAULT false NOT NULL,
	"user_label_prefix" text DEFAULT '' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_queries_share_token_unique" UNIQUE("share_token")
);
--> statement-breakpoint
CREATE TABLE "share_targets" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "share_targets_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"custom_url" text,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "websub_subscriptions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "websub_subscriptions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"feed_id" integer NOT NULL,
	"hub_url" text NOT NULL,
	"topic_url" text NOT NULL,
	"secret" text NOT NULL,
	"lease_expires_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "websub_subscriptions_feed_id_unique" UNIQUE("feed_id")
);
--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_feed_id_feeds_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."feeds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_labels" ADD CONSTRAINT "entry_labels_label_id_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."labels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_labels" ADD CONSTRAINT "entry_labels_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feeds" ADD CONSTRAINT "feeds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feeds" ADD CONSTRAINT "feeds_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feeds" ADD CONSTRAINT "feeds_favicon_hash_favicons_hash_fk" FOREIGN KEY ("favicon_hash") REFERENCES "public"."favicons"("hash") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feeds" ADD CONSTRAINT "feeds_custom_favicon_hash_favicons_hash_fk" FOREIGN KEY ("custom_favicon_hash") REFERENCES "public"."favicons"("hash") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "filter_rules" ADD CONSTRAINT "filter_rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "filter_rules" ADD CONSTRAINT "filter_rules_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "filter_rules" ADD CONSTRAINT "filter_rules_feed_id_feeds_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."feeds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_queries" ADD CONSTRAINT "saved_queries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_targets" ADD CONSTRAINT "share_targets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "websub_subscriptions" ADD CONSTRAINT "websub_subscriptions_feed_id_feeds_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."feeds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_user_name_unique" ON "categories" USING btree ("user_id","name");--> statement-breakpoint
CREATE INDEX "categories_user_id_idx" ON "categories" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "entries_feed_guid_unique" ON "entries" USING btree ("feed_id","guid");--> statement-breakpoint
CREATE INDEX "entries_user_id_desc_idx" ON "entries" USING btree ("user_id","id" DESC);--> statement-breakpoint
CREATE INDEX "entries_user_feed_id_desc_idx" ON "entries" USING btree ("user_id","feed_id","id" DESC);--> statement-breakpoint
CREATE INDEX "entries_user_unread_idx" ON "entries" USING btree ("user_id","id" DESC) WHERE NOT "entries"."is_read";--> statement-breakpoint
CREATE INDEX "entries_user_feed_unread_idx" ON "entries" USING btree ("user_id","feed_id","id" DESC) WHERE NOT "entries"."is_read";--> statement-breakpoint
CREATE INDEX "entries_user_favorite_idx" ON "entries" USING btree ("user_id","id" DESC) WHERE "entries"."is_favorite";--> statement-breakpoint
CREATE INDEX "entries_user_published_idx" ON "entries" USING btree ("user_id","published_at" DESC);--> statement-breakpoint
CREATE INDEX "entries_user_modified_idx" ON "entries" USING btree ("user_id","user_modified_at");--> statement-breakpoint
CREATE INDEX "entries_search_vector_gin" ON "entries" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "entries_article_tags_gin" ON "entries" USING gin ("article_tags");--> statement-breakpoint
CREATE INDEX "entries_title_trgm_gin" ON "entries" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "entries_content_text_trgm_gin" ON "entries" USING gin ("content_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "entry_labels_entry_id_idx" ON "entry_labels" USING btree ("entry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "feeds_user_url_unique" ON "feeds" USING btree ("user_id","url");--> statement-breakpoint
CREATE INDEX "feeds_user_category_idx" ON "feeds" USING btree ("user_id","category_id");--> statement-breakpoint
CREATE INDEX "feeds_user_visibility_idx" ON "feeds" USING btree ("user_id","visibility");--> statement-breakpoint
CREATE INDEX "feeds_due_fetch_idx" ON "feeds" USING btree ("next_fetch_at") WHERE NOT "feeds"."muted";--> statement-breakpoint
CREATE INDEX "filter_rules_user_scope_idx" ON "filter_rules" USING btree ("user_id","scope");--> statement-breakpoint
CREATE UNIQUE INDEX "labels_user_name_unique" ON "labels" USING btree ("user_id","name");--> statement-breakpoint
CREATE INDEX "saved_queries_user_id_idx" ON "saved_queries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "share_targets_user_id_idx" ON "share_targets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "websub_topic_idx" ON "websub_subscriptions" USING btree ("topic_url");