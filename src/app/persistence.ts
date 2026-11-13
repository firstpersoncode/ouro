import pg from "pg";
import { randomUUID } from "node:crypto";
import type { AuditRecord, AuditStore } from "./audit.js";
import type { OutboxItem, OutboxInput, OutboxStore } from "./outbox.js";

interface AuditRow {
  id: string;
  actor_id: string;
  actor_role: string;
  action: string;
  target_record_id: string | null;
  change_reference: string | null;
  occurred_at: Date;
  metadata: Record<string, unknown> | null;
}

interface OutboxRow {
  id: string;
  topic: string;
  payload: unknown;
  attempts: number;
  next_attempt_at: Date;
  status: string;
  error: string | null;
}

function mapAuditRow(row: AuditRow): AuditRecord {
  return {
    id: row.id,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    action: row.action,
    targetRecordId: row.target_record_id ?? undefined,
    changeReference: row.change_reference ?? undefined,
    timestamp: row.occurred_at,
    metadata: row.metadata ?? undefined,
  };
}

function mapOutboxRow(row: OutboxRow): OutboxItem {
  return {
    id: row.id,
    topic: row.topic,
    payload: row.payload,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    status: row.status as OutboxItem["status"],
    error: row.error ?? undefined,
  };
}

export class PgAuditStore implements AuditStore {
  constructor(private readonly client: pg.ClientBase) {}

  async append(record: AuditRecord): Promise<void> {
    await this.client.query(
      `
      INSERT INTO audit_events (
        id, actor_id, actor_role, action, target_record_id,
        change_reference, occurred_at, metadata
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `,
      [
        record.id,
        record.actorId,
        record.actorRole,
        record.action,
        record.targetRecordId ?? null,
        record.changeReference ?? null,
        record.timestamp,
        record.metadata ?? null,
      ],
    );
  }
}

export class PgOutboxStore implements OutboxStore {
  constructor(private readonly client: pg.ClientBase) {}

  async enqueue(item: OutboxInput): Promise<OutboxItem> {
    const result = await this.client.query<OutboxRow>(
      `
      INSERT INTO outbox_items (id, topic, payload, attempts, next_attempt_at, status)
      VALUES ($1, $2, $3, 0, now(), 'pending')
      RETURNING id, topic, payload, attempts, next_attempt_at, status, error
      `,
      [randomUUID(), item.topic, JSON.stringify(item.payload)],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Outbox insert did not return a row.");
    return mapOutboxRow(row);
  }

  async claim(batchSize: number): Promise<OutboxItem[]> {
    const result = await this.client.query<OutboxRow>(
      `
      UPDATE outbox_items
      SET status = 'claimed', updated_at = now()
      WHERE id IN (
        SELECT id FROM outbox_items
        WHERE status = 'pending' AND next_attempt_at <= now()
        ORDER BY next_attempt_at
        LIMIT $1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, topic, payload, attempts, next_attempt_at, status, error
      `,
      [batchSize],
    );
    return result.rows.map(mapOutboxRow);
  }

  async complete(id: string): Promise<void> {
    const result = await this.client.query(
      "UPDATE outbox_items SET status = 'delivered', updated_at = now() WHERE id = $1",
      [id],
    );
    if (result.rowCount === 0) throw new Error(`Outbox item ${id} not found.`);
  }

  async fail(id: string, error: string, retryAfterMs = 1000): Promise<void> {
    const result = await this.client.query(
      `
      UPDATE outbox_items
      SET status = 'pending',
          attempts = attempts + 1,
          error = $2,
          next_attempt_at = now() + ($3::bigint * interval '1 millisecond'),
          updated_at = now()
      WHERE id = $1
      `,
      [id, error, retryAfterMs],
    );
    if (result.rowCount === 0) throw new Error(`Outbox item ${id} not found.`);
  }
}

export interface PgStores {
  audit: PgAuditStore;
  outbox: PgOutboxStore;
}

/** Both stores share the same client so a caller can wrap them in one transaction. */
export function createPgStores(client: pg.ClientBase): PgStores {
  return {
    audit: new PgAuditStore(client),
    outbox: new PgOutboxStore(client),
  };
}
