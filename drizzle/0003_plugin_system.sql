CREATE TYPE "public"."plugin_scope" AS ENUM('system', 'user');--> statement-breakpoint
CREATE TABLE "plugin_kv" (
	"plugin_id" text NOT NULL,
	"user_id" integer DEFAULT 0 NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"expires_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plugin_kv_plugin_id_user_id_key_pk" PRIMARY KEY("plugin_id","user_id","key")
);
--> statement-breakpoint
CREATE TABLE "plugin_states" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "plugin_states_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"plugin_id" text NOT NULL,
	"scope" "plugin_scope" NOT NULL,
	"user_id" integer,
	"enabled" boolean DEFAULT false NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "plugin_states" ADD CONSTRAINT "plugin_states_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "plugin_kv_expires_idx" ON "plugin_kv" USING btree ("expires_at") WHERE "plugin_kv"."expires_at" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "plugin_states_system_unique" ON "plugin_states" USING btree ("plugin_id") WHERE "plugin_states"."scope" = 'system';--> statement-breakpoint
CREATE UNIQUE INDEX "plugin_states_user_unique" ON "plugin_states" USING btree ("plugin_id","user_id") WHERE "plugin_states"."scope" = 'user';--> statement-breakpoint
CREATE INDEX "plugin_states_user_idx" ON "plugin_states" USING btree ("user_id");