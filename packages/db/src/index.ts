import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export type Db = ReturnType<typeof createDb>;

export function createDb(url: string) {
  const client = postgres(url, { max: 10 });
  return drizzle(client, { schema });
}

/**
 * 测试/演示用：PGlite（进程内 Postgres，无需 Docker）。
 * 自动执行 drizzle 生成的迁移 SQL。
 */
export async function createTestDb() {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
  const client = new PGlite();
  await migratePglite(client);
  return { db: drizzlePglite(client, { schema }), client };
}

export async function migratePglite(client: { exec: (sql: string) => Promise<unknown> }) {
  const migrationsDir = join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "drizzle",
  );
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const raw = readFileSync(join(migrationsDir, file), "utf8");
    for (const stmt of raw.split("--> statement-breakpoint")) {
      const trimmed = stmt.trim();
      if (trimmed) await client.exec(trimmed);
    }
  }
}

export * from "./schema.js";
