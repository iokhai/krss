CREATE TYPE "public"."user_language" AS ENUM('en', 'zh-CN');--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "system_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"title" text DEFAULT 'krss' NOT NULL,
	"base_url" text DEFAULT '' NOT NULL,
	"default_language" "user_language" DEFAULT 'en' NOT NULL,
	"api_enabled" boolean DEFAULT true NOT NULL,
	"max_registrations" integer DEFAULT 1 NOT NULL,
	"pubsubhubbub_enabled" boolean DEFAULT false NOT NULL,
	"limits" jsonb DEFAULT '{"cookieDurationSeconds":7776000,"cacheDurationSeconds":800,"cacheDurationMinSeconds":60,"cacheDurationMaxSeconds":86400,"retryAfterDefaultSeconds":1500,"retryAfterMaxSeconds":172800,"timeoutSeconds":20,"parallelRefresh":10,"maxFeeds":131072,"maxCategories":16384,"maxFaviconBytes":1048576,"maxSearchLength":16384,"maxSearchParenthesesDepth":32}'::jsonb NOT NULL,
	"http_options" jsonb DEFAULT '{"proxyUrl":"","verifyTls":true,"userAgent":"krss/0.1 (+https://github.com/krss)"}'::jsonb NOT NULL,
	"internal_host_allowlist" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "system_settings_singleton" CHECK ("system_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "users_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"username" "citext" NOT NULL,
	"email" text,
	"password_hash" text NOT NULL,
	"api_password_hash" text,
	"fever_key" text,
	"is_admin" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"language" "user_language" DEFAULT 'en' NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"preferences" jsonb DEFAULT '{"theme":"system","contentWidth":"medium","postsPerPage":50,"ttlDefault":3600,"dynamicOpmlTtlDefault":43200,"sort":"id","sortOrder":"DESC","showUnreadCount":"all","hideReadFeeds":false,"showFavicons":true,"showSummary":true,"showThumbnails":true,"markUpdatedArticleUnread":false,"paneWidths":{"sidebar":248,"list":340},"archiving":{"keepPeriod":"P3M","keepMax":200,"keepMin":50,"keepFavorites":true,"keepLabels":true,"keepUnreads":false},"markWhen":{"article":true,"gone":false,"maxNUnread":false,"reception":false,"sameTitleInFeed":false,"scroll":false,"focus":false,"site":true},"shortcuts":{"actualize":"q","mark_read":"r","mark_favorite":"f","go_website":"space","next_entry":"j","next_unread_entry":"h","prev_entry":"k","skip_next_entry":"n","skip_prev_entry":"p","first_entry":"home","last_entry":"end","mylabels":"l","auto_share":"s","focus_search":"a","toggle_aside":"t","close_menus":"escape"}}'::jsonb NOT NULL,
	"last_active_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_fever_key_unique" ON "users" USING btree ("fever_key") WHERE "users"."fever_key" IS NOT NULL;