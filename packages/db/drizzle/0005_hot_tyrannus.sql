CREATE TABLE "advisories" (
	"id" text PRIMARY KEY NOT NULL,
	"ecosystem" text NOT NULL,
	"package_name" text NOT NULL,
	"severity" text DEFAULT 'unknown' NOT NULL,
	"affected_ranges" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fixed_versions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"url" text,
	"published_at" timestamp with time zone,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "analysis_artifacts" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"commit_sha" text NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contributor_stats" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"window_start" date NOT NULL,
	"total_contributors" integer,
	"commits_90d" integer,
	"active_90d" integer,
	"bus_factor" real,
	"top1_share" real,
	"pr_merge_median_h" real,
	"first_response_median_h" real,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contributors" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"login" text NOT NULL,
	"avatar_url" text,
	"commits" integer DEFAULT 0 NOT NULL,
	"first_commit_at" timestamp with time zone,
	"last_commit_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dependents_count" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"source" text NOT NULL,
	"count" integer NOT NULL,
	"license_note" text DEFAULT '' NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "package_metrics" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"ecosystem" text NOT NULL,
	"package_name" text NOT NULL,
	"downloads_30d" integer,
	"source" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"raw" jsonb
);
--> statement-breakpoint
CREATE TABLE "release_summaries" (
	"id" serial PRIMARY KEY NOT NULL,
	"release_id" integer NOT NULL,
	"summary_1l" text,
	"highlights" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"breaking_details" jsonb,
	"perf_numbers" jsonb,
	"model" text,
	"cost_usd" real DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'partial' NOT NULL,
	"pipeline_version" text DEFAULT 'release/v1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repo_advisories" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"advisory_id" text NOT NULL,
	"affected" boolean DEFAULT false NOT NULL,
	"patched_in" text,
	"status" text DEFAULT 'unknown' NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repo_deps" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"ecosystem" text NOT NULL,
	"name" text NOT NULL,
	"version_req" text,
	"dep_kind" text DEFAULT 'prod' NOT NULL,
	"resolved_version" text,
	"outdated" boolean,
	"parsed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runbooks" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"commit_sha" text NOT NULL,
	"rating" text,
	"fail_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"env" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"external_services" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"verify_cmd" text,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confidence" real,
	"pipeline_version" text DEFAULT 'run/v1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "analysis_artifacts" ADD CONSTRAINT "analysis_artifacts_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contributor_stats" ADD CONSTRAINT "contributor_stats_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contributors" ADD CONSTRAINT "contributors_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dependents_count" ADD CONSTRAINT "dependents_count_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_metrics" ADD CONSTRAINT "package_metrics_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_summaries" ADD CONSTRAINT "release_summaries_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_advisories" ADD CONSTRAINT "repo_advisories_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_advisories" ADD CONSTRAINT "repo_advisories_advisory_id_advisories_id_fk" FOREIGN KEY ("advisory_id") REFERENCES "public"."advisories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_deps" ADD CONSTRAINT "repo_deps_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runbooks" ADD CONSTRAINT "runbooks_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "advisories_eco_pkg_idx" ON "advisories" USING btree ("ecosystem","package_name");--> statement-breakpoint
CREATE INDEX "advisories_published_idx" ON "advisories" USING btree ("published_at");--> statement-breakpoint
CREATE UNIQUE INDEX "analysis_artifacts_uq" ON "analysis_artifacts" USING btree ("repo_id","commit_sha","kind","version");--> statement-breakpoint
CREATE INDEX "analysis_artifacts_repo_kind_idx" ON "analysis_artifacts" USING btree ("repo_id","kind","version");--> statement-breakpoint
CREATE UNIQUE INDEX "contributor_stats_uq" ON "contributor_stats" USING btree ("repo_id","window_start");--> statement-breakpoint
CREATE UNIQUE INDEX "contributors_uq" ON "contributors" USING btree ("repo_id","login");--> statement-breakpoint
CREATE UNIQUE INDEX "dependents_count_uq" ON "dependents_count" USING btree ("repo_id","source");--> statement-breakpoint
CREATE UNIQUE INDEX "package_metrics_uq" ON "package_metrics" USING btree ("repo_id","ecosystem","package_name");--> statement-breakpoint
CREATE INDEX "package_metrics_downloads_idx" ON "package_metrics" USING btree ("downloads_30d");--> statement-breakpoint
CREATE UNIQUE INDEX "release_summaries_uq" ON "release_summaries" USING btree ("release_id","pipeline_version");--> statement-breakpoint
CREATE UNIQUE INDEX "repo_advisories_uq" ON "repo_advisories" USING btree ("repo_id","advisory_id");--> statement-breakpoint
CREATE UNIQUE INDEX "repo_deps_uq" ON "repo_deps" USING btree ("repo_id","ecosystem","name","dep_kind");--> statement-breakpoint
CREATE INDEX "repo_deps_repo_kind_idx" ON "repo_deps" USING btree ("repo_id","dep_kind");--> statement-breakpoint
CREATE INDEX "repo_deps_eco_name_idx" ON "repo_deps" USING btree ("ecosystem","name");--> statement-breakpoint
CREATE UNIQUE INDEX "runbooks_uq" ON "runbooks" USING btree ("repo_id","commit_sha","pipeline_version");