import pg from "pg";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { auditEvents, outboxItems } from "./schema.js";
import { eq, and, lte, inArray, sql } from "drizzle-orm";
import { withTransaction } from "./migrations.js";
import type { AuditRecord, AuditStore } from "../app/audit.js";
import type { OutboxItem, OutboxInput, OutboxStore } from "../app/outbox.js";

export class PgAuditStore implements AuditStore {
  readonly client: pg.ClientBase;
  private readonly db: any;

  constructor(client: pg.ClientBase) {
    this.client = client;
    this.db = drizzle(client as unknown as pg.Client);
  }

  async append(record: AuditRecord): Promise<void> {
    await this.db.insert(auditEvents).values({
      id: record.id,
      actorId: record.actorId,
      actorRole: record.actorRole,
      action: record.action,
      targetRecordId: record.targetRecordId ?? null,
      changeReference: record.changeReference ?? null,
      occurredAt: record.timestamp,
      metadata: record.metadata ?? null,
    });
  }
}

export class PgOutboxStore implements OutboxStore {
  readonly client: pg.ClientBase;
  private readonly db: any;

  constructor(client: pg.ClientBase) {
    this.client = client;
    this.db = drizzle(client as unknown as pg.Client);
  }

  async enqueue(item: OutboxInput): Promise<OutboxItem> {
    const rows = await this.db
      .insert(outboxItems)
      .values({
        id: randomUUID(),
        topic: item.topic,
        payload: item.payload,
        attempts: 0,
        nextAttemptAt: new Date(),
        status: "pending",
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error("Outbox insert did not return a row.");
    return {
      id: row.id,
      topic: row.topic,
      payload: row.payload,
      attempts: row.attempts,
      nextAttemptAt: row.nextAttemptAt,
      status: row.status as OutboxItem["status"],
      error: row.error ?? undefined,
    };
  }

  async claim(batchSize: number): Promise<OutboxItem[]> {
    return withTransaction(this.client, async () => {
      const pending = await this.db
        .select({ id: outboxItems.id })
        .from(outboxItems)
        .where(and(eq(outboxItems.status, "pending"), lte(outboxItems.nextAttemptAt, new Date())))
        .orderBy(outboxItems.nextAttemptAt)
        .limit(batchSize)
        .for("update", { skipLocked: true });
      const ids = pending.map((row: any) => row.id);
      if (ids.length === 0) return [];
      const updated = await this.db
        .update(outboxItems)
        .set({ status: "claimed", claimedAt: new Date(), updatedAt: new Date() })
        .where(inArray(outboxItems.id, ids))
        .returning();
      return updated.map((row: any) => ({
        id: row.id,
        topic: row.topic,
        payload: row.payload,
        attempts: row.attempts,
        nextAttemptAt: row.nextAttemptAt,
        status: row.status as OutboxItem["status"],
        error: row.error ?? undefined,
        claimedAt: row.claimedAt ?? undefined,
      }));
    });
  }

  async complete(id: string): Promise<void> {
    const result = await this.db
      .update(outboxItems)
      .set({ status: "delivered", updatedAt: new Date() })
      .where(eq(outboxItems.id, id))
      .returning({ id: outboxItems.id });
    if (result.length === 0) throw new Error(`Outbox item ${id} not found.`);
  }

  async fail(id: string, error: string, retryAfterMs = 1000): Promise<void> {
    const result = await this.db
      .update(outboxItems)
      .set({
        status: "pending",
        attempts: sql`${outboxItems.attempts} + 1`,
        error,
        claimedAt: null,
        nextAttemptAt: new Date(Date.now() + retryAfterMs),
        updatedAt: new Date(),
      })
      .where(eq(outboxItems.id, id))
      .returning({ id: outboxItems.id });
    if (result.length === 0) throw new Error(`Outbox item ${id} not found.`);
  }

  async reclaim(staleBefore: Date): Promise<number> {
    const result = await this.db
      .update(outboxItems)
      .set({ status: "pending", claimedAt: null, nextAttemptAt: new Date(), updatedAt: new Date() })
      .where(and(eq(outboxItems.status, "claimed"), lte(outboxItems.claimedAt, staleBefore)))
      .returning({ id: outboxItems.id });
    return result.length;
  }
}

export interface PgStores {
  audit: PgAuditStore;
  outbox: PgOutboxStore;
}

export function createPgStores(client: pg.ClientBase): PgStores {
  return {
    audit: new PgAuditStore(client),
    outbox: new PgOutboxStore(client),
  };
}
