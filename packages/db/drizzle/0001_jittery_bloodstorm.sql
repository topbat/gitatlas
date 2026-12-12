CREATE TABLE "chunks" (
	"id" serial PRIMARY KEY NOT NULL,
	"repo_id" integer NOT NULL,
	"commit_sha" text NOT NULL,
	"path" text NOT NULL,
	"lang" text,
	"symbol_path" text,
	"start_line" integer NOT NULL,
	"end_line" integer NOT NULL,
	"content" text NOT NULL,
	"vec" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"content_hash" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chunks_repo_commit_idx" ON "chunks" USING btree ("repo_id","commit_sha");--> statement-breakpoint
CREATE UNIQUE INDEX "chunks_uq" ON "chunks" USING btree ("repo_id","commit_sha","path","start_line");