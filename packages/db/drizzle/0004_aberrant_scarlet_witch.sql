CREATE TABLE "collection_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"task" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"duration_ms" integer NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"repo_full_name" text,
	"error_kind" text,
	"error_message" text,
	"http_status" integer,
	"etag_hit" boolean DEFAULT false NOT NULL,
	"cost_requests" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dead_letters" (
	"id" serial PRIMARY KEY NOT NULL,
	"task" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_kind" text NOT NULL,
	"error_message" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replayed_run_id" integer,
	"replayed_at" timestamp with time zone,
	"resolved" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "github_etags" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_full_name" text NOT NULL,
	"resource" text NOT NULL,
	"etag" text NOT NULL,
	"last_modified" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quota_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"dt" date NOT NULL,
	"window" text NOT NULL,
	"used" integer DEFAULT 0 NOT NULL,
	"limit" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repo_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dead_letters" ADD CONSTRAINT "dead_letters_replayed_run_id_collection_runs_id_fk" FOREIGN KEY ("replayed_run_id") REFERENCES "public"."collection_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_events" ADD CONSTRAINT "repo_events_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collection_runs_task_started_idx" ON "collection_runs" USING btree ("task","started_at");--> statement-breakpoint
CREATE INDEX "dead_letters_resolved_idx" ON "dead_letters" USING btree ("resolved","created_at");--> statement-breakpoint
CREATE INDEX "dead_letters_task_idx" ON "dead_letters" USING btree ("task","error_kind");--> statement-breakpoint
CREATE UNIQUE INDEX "github_etags_repo_resource_uq" ON "github_etags" USING btree ("repo_full_name","resource");--> statement-breakpoint
CREATE UNIQUE INDEX "quota_ledger_dt_window_uq" ON "quota_ledger" USING btree ("dt","window");--> statement-breakpoint
CREATE UNIQUE INDEX "repo_events_dedupe_uq" ON "repo_events" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "repo_events_repo_idx" ON "repo_events" USING btree ("repo_id","occurred_at");--> statement-breakpoint
CREATE INDEX "repo_events_type_idx" ON "repo_events" USING btree ("type","created_at");