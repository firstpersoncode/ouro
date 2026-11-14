import pg from "pg";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";

export interface MigrationRunnerOptions {
  client: pg.ClientBase;
}

const migrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../drizzle",
);

export async function applyMigrations(options: MigrationRunnerOptions): Promise<string[]> {
  const client = options.client;
  const db: any = drizzle(client as unknown as pg.Client);

  let before = 0;
  try {
    const result = await db.execute(sql`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations`);
    before = Number(result.rows?.[0]?.count ?? 0);
  } catch {
    before = 0;
  }

  await migrate(db, { migrationsFolder });

  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries: Array<{ tag: string }>;
  };
  const result = await db.execute(sql`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations`);
  const after = Number(result.rows?.[0]?.count ?? 0);
  const newlyAppliedCount = Math.max(0, after - before);
  if (newlyAppliedCount === 0) return [];
  return journal.entries.slice(-newlyAppliedCount).map((entry) => entry.tag);
}

export async function connectDatabase(connectionString: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  return client;
}

export async function withTransaction<T>(
  client: pg.ClientBase,
  fn: (tx: pg.ClientBase) => Promise<T>,
): Promise<T> {
  const db: any = drizzle(client as unknown as pg.Client);
  try {
    await db.execute(sql`BEGIN`);
    const result = await fn(client);
    await db.execute(sql`COMMIT`);
    return result;
  } catch (error) {
    await db.execute(sql`ROLLBACK`).catch(() => undefined);
    throw error;
  }
}
