import pg from "pg";

export interface Migration {
  id: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: "0001_audit_and_outbox",
    sql: `
      CREATE TABLE audit_events (
        id UUID PRIMARY KEY,
        actor_id TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        target_record_id TEXT,
        change_reference TEXT,
        occurred_at TIMESTAMPTZ NOT NULL,
        metadata JSONB
      );
      CREATE TABLE outbox_items (
        id UUID PRIMARY KEY,
        topic TEXT NOT NULL,
        payload JSONB NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TIMESTAMPTZ NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX outbox_items_pending_idx
        ON outbox_items (next_attempt_at)
        WHERE status = 'pending';
    `,
  },
];

export interface MigrationRunnerOptions {
  /** SQL client already connected to the target database. */
  client: pg.ClientBase;
  migrations?: Migration[];
}

/**
 * Applies migrations idempotently. Each migration runs inside a transaction
 * and is recorded in a dedicated history table before commit.
 */
export async function applyMigrations(options: MigrationRunnerOptions): Promise<string[]> {
  const client = options.client;
  const migrations = options.migrations ?? MIGRATIONS;
  await client.query(`
    CREATE TABLE IF NOT EXISTS migration_history (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  const applied: string[] = [];
  for (const migration of migrations) {
    const existing = await client.query<{ id: string }>(
      "SELECT id FROM migration_history WHERE id = $1",
      [migration.id],
    );
    if (existing.rowCount && existing.rowCount > 0) continue;
    try {
      await client.query("BEGIN");
      await client.query(migration.sql);
      await client.query(
        "INSERT INTO migration_history (id) VALUES ($1)",
        [migration.id],
      );
      await client.query("COMMIT");
      applied.push(migration.id);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  }
  return applied;
}

export async function connectDatabase(
  connectionString: string,
): Promise<pg.Client> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  return client;
}

/** Shared transaction helper for later domain operations. */
export async function withTransaction<T>(
  client: pg.ClientBase,
  fn: (tx: pg.ClientBase) => Promise<T>,
): Promise<T> {
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}
