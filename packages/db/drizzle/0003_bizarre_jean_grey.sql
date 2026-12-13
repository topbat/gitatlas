CREATE TABLE "citation_checks" (
	"id" serial PRIMARY KEY NOT NULL,
	"artifact_kind" text NOT NULL,
	"artifact_id" text NOT NULL,
	"path" text NOT NULL,
	"start_line" integer,
	"end_line" integer,
	"symbol_path" text,
	"verdict" text NOT NULL,
	"reason" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ranking_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"board" text NOT NULL,
	"dt" date NOT NULL,
	"repo_id" integer NOT NULL,
	"rank" integer NOT NULL,
	"score" real NOT NULL,
	"factors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"scoring_version" text DEFAULT 'rank/v1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "releases" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"tag" text NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"breaking" boolean DEFAULT false NOT NULL,
	"summary" text,
	"detail" text,
	"perf" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"migration_note" text,
	"learning_impact" jsonb
);
--> statement-breakpoint
CREATE TABLE "repo_scores" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"commit_sha" text NOT NULL,
	"kind" text NOT NULL,
	"dims" jsonb NOT NULL,
	"weights" jsonb NOT NULL,
	"overall" real,
	"covered_weight" real DEFAULT 0 NOT NULL,
	"cohort" text,
	"cohort_percentile" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runbook_verifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"commit_sha" text NOT NULL,
	"grade" text NOT NULL,
	"sandbox" text,
	"result" text,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deep_dive_chapters" ADD COLUMN "citation_stats" jsonb;--> statement-breakpoint
ALTER TABLE "diagram_ir" ADD COLUMN "steps" jsonb;--> statement-breakpoint
ALTER TABLE "metrics_daily" ADD COLUMN "stars_delta" integer;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "run_grade" text;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "health_score" integer;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "learn_score" integer;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "confidence" real;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "tech_stack" jsonb;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "categories" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "github_created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ranking_snapshots" ADD CONSTRAINT "ranking_snapshots_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_scores" ADD CONSTRAINT "repo_scores_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runbook_verifications" ADD CONSTRAINT "runbook_verifications_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "citation_checks_artifact_idx" ON "citation_checks" USING btree ("artifact_kind","artifact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ranking_snapshots_uq" ON "ranking_snapshots" USING btree ("board","dt","repo_id");--> statement-breakpoint
CREATE INDEX "ranking_snapshots_board_idx" ON "ranking_snapshots" USING btree ("board","dt","rank");--> statement-breakpoint
CREATE UNIQUE INDEX "releases_uq" ON "releases" USING btree ("repo_id","tag");--> statement-breakpoint
CREATE INDEX "releases_published_idx" ON "releases" USING btree ("repo_id","published_at");--> statement-breakpoint
CREATE UNIQUE INDEX "repo_scores_uq" ON "repo_scores" USING btree ("repo_id","commit_sha","kind","version");--> statement-breakpoint
CREATE INDEX "repo_scores_latest_idx" ON "repo_scores" USING btree ("repo_id","kind","version");--> statement-breakpoint
CREATE UNIQUE INDEX "runbook_verifications_uq" ON "runbook_verifications" USING btree ("repo_id","commit_sha");--> statement-breakpoint
CREATE INDEX "repos_run_grade_idx" ON "repos" USING btree ("run_grade");