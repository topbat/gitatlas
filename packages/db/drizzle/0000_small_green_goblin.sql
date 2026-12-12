CREATE TABLE "deep_dive_chapters" (
	"id" serial PRIMARY KEY NOT NULL,
	"report_id" integer NOT NULL,
	"chapter_id" text NOT NULL,
	"content_hash" text NOT NULL,
	"confidence" real DEFAULT 0 NOT NULL,
	"doc" jsonb NOT NULL,
	"status" text DEFAULT 'partial' NOT NULL,
	"model" text,
	"cost_usd" real DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deep_dive_reports" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"source_commit" text NOT NULL,
	"tier" text NOT NULL,
	"coverage_total" integer DEFAULT 0 NOT NULL,
	"coverage_covered" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "diagram_ir" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"commit_sha" text NOT NULL,
	"diagram_type" text NOT NULL,
	"ir" jsonb NOT NULL,
	"layout" jsonb,
	"svg_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "doc_blocks" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"path" text NOT NULL,
	"commit_sha" text NOT NULL,
	"block_index" integer NOT NULL,
	"heading" text,
	"block_hash" text NOT NULL,
	"source_text" text NOT NULL,
	"ast_meta" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "metrics_daily" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"dt" date NOT NULL,
	"stars" integer DEFAULT 0 NOT NULL,
	"commits" integer DEFAULT 0 NOT NULL,
	"releases" integer DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'api' NOT NULL,
	"metric_version" text DEFAULT 'v1' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repos" (
	"id" serial PRIMARY KEY NOT NULL,
	"github_id" bigint NOT NULL,
	"full_name" text NOT NULL,
	"description" text,
	"primary_language" text,
	"stars" integer DEFAULT 0 NOT NULL,
	"forks" integer DEFAULT 0 NOT NULL,
	"open_issues" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"license_spdx" text,
	"topics" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tier" text DEFAULT 'C' NOT NULL,
	"default_branch" text DEFAULT 'main' NOT NULL,
	"head_sha" text,
	"pushed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"repo_id" integer NOT NULL,
	"channel" text DEFAULT 'web' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "terms" (
	"id" serial PRIMARY KEY NOT NULL,
	"term_en" text NOT NULL,
	"term_zh" text NOT NULL,
	"domain" text DEFAULT 'general' NOT NULL,
	"status" text DEFAULT 'machine' NOT NULL,
	"aliases" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"do_not_translate" boolean DEFAULT false NOT NULL,
	"source" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "translations" (
	"id" serial PRIMARY KEY NOT NULL,
	"block_hash" text NOT NULL,
	"lang" text DEFAULT 'zh' NOT NULL,
	"text" text NOT NULL,
	"model" text NOT NULL,
	"pipeline_version" text NOT NULL,
	"status" text DEFAULT 'ok' NOT NULL,
	"quality" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deep_dive_chapters" ADD CONSTRAINT "deep_dive_chapters_report_id_deep_dive_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."deep_dive_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deep_dive_reports" ADD CONSTRAINT "deep_dive_reports_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagram_ir" ADD CONSTRAINT "diagram_ir_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_blocks" ADD CONSTRAINT "doc_blocks_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metrics_daily" ADD CONSTRAINT "metrics_daily_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "deep_dive_chapter_uq" ON "deep_dive_chapters" USING btree ("report_id","chapter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "deep_dive_repo_commit_uq" ON "deep_dive_reports" USING btree ("repo_id","source_commit");--> statement-breakpoint
CREATE UNIQUE INDEX "diagram_ir_uq" ON "diagram_ir" USING btree ("repo_id","commit_sha","diagram_type");--> statement-breakpoint
CREATE UNIQUE INDEX "doc_blocks_uq" ON "doc_blocks" USING btree ("repo_id","path","commit_sha","block_index");--> statement-breakpoint
CREATE UNIQUE INDEX "metrics_daily_repo_dt_uq" ON "metrics_daily" USING btree ("repo_id","dt");--> statement-breakpoint
CREATE UNIQUE INDEX "repos_github_id_uq" ON "repos" USING btree ("github_id");--> statement-breakpoint
CREATE UNIQUE INDEX "repos_full_name_uq" ON "repos" USING btree ("full_name");--> statement-breakpoint
CREATE INDEX "repos_tier_idx" ON "repos" USING btree ("tier");--> statement-breakpoint
CREATE UNIQUE INDEX "subscriptions_user_repo_uq" ON "subscriptions" USING btree ("user_id","repo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "terms_uq" ON "terms" USING btree ("term_en","domain");--> statement-breakpoint
CREATE UNIQUE INDEX "translations_uq" ON "translations" USING btree ("block_hash","lang");