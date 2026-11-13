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
  {
    id: "0002_documentation",
    sql: `
      CREATE TABLE documents (
        id UUID PRIMARY KEY,
        parent_id UUID REFERENCES documents(id) ON DELETE CASCADE,
        sibling_order INTEGER NOT NULL DEFAULT 0,
        page_type TEXT NOT NULL,
        title TEXT NOT NULL,
        content_blocks JSONB NOT NULL DEFAULT '[]',
        metadata JSONB NOT NULL DEFAULT '{}',
        owner_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE document_revisions (
        id UUID PRIMARY KEY,
        document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL,
        content_blocks JSONB NOT NULL DEFAULT '[]',
        metadata JSONB NOT NULL DEFAULT '{}',
        actor_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (document_id, revision)
      );
      CREATE TABLE document_provider_mappings (
        id UUID PRIMARY KEY,
        document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        provider_workspace_id TEXT,
        provider_page_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (provider, provider_workspace_id, provider_page_id)
      );
      CREATE TABLE document_sync_state (
        id UUID PRIMARY KEY,
        document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        cursor TEXT,
        last_success_at TIMESTAMPTZ,
        error TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (document_id, provider)
      );
    `,
  },
  {
    id: "0003_messaging",
    sql: `
      CREATE TABLE conversations (
        id UUID PRIMARY KEY,
        title TEXT NOT NULL,
        conversation_type TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE conversation_provider_mappings (
        id UUID PRIMARY KEY,
        conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        provider_workspace_id TEXT,
        provider_channel_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (provider, provider_workspace_id, provider_channel_id)
      );
      CREATE TABLE messages (
        id UUID PRIMARY KEY,
        conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        thread_root_message_id UUID REFERENCES messages(id) ON DELETE CASCADE,
        sender_id TEXT NOT NULL,
        sender_role TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE message_attachments (
        id UUID PRIMARY KEY,
        message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        file_name TEXT NOT NULL,
        mime_type TEXT,
        size_bytes BIGINT,
        storage_key TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: "0004_dashboard_sessions",
    sql: `
      CREATE TABLE dashboard_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        token_hash TEXT NOT NULL UNIQUE,
        actor_id TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ
      );
      CREATE INDEX dashboard_sessions_token_hash_idx ON dashboard_sessions (token_hash);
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
