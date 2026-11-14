import { randomUUID } from "node:crypto";

export type OutboxStatus = "pending" | "claimed" | "delivered" | "failed";

export interface OutboxItem {
  id: string;
  topic: string;
  payload: unknown;
  attempts: number;
  nextAttemptAt: Date;
  status: OutboxStatus;
  error?: string;
}

export type OutboxInput = Pick<OutboxItem, "topic" | "payload">;

export interface OutboxStore {
  enqueue(item: OutboxInput): Promise<OutboxItem>;
  claim(batchSize: number): Promise<OutboxItem[]>;
  complete(id: string): Promise<void>;
  fail(id: string, error: string, retryAfterMs?: number): Promise<void>;
  reclaim(staleBefore: Date): Promise<number>;
}

export interface OutboxHandler {
  (item: OutboxItem): Promise<void> | void;
}

export class InMemoryOutboxStore implements OutboxStore {
  private readonly items = new Map<string, OutboxItem>();

  async enqueue(item: OutboxInput): Promise<OutboxItem> {
    const record: OutboxItem = {
      ...item,
      id: randomUUID(),
      attempts: 0,
      nextAttemptAt: new Date(),
      status: "pending",
    };
    this.items.set(record.id, record);
    return record;
  }

  async claim(batchSize: number): Promise<OutboxItem[]> {
    const now = new Date();
    const claimed: OutboxItem[] = [];
    for (const item of this.items.values()) {
      if (claimed.length >= batchSize) break;
      if (item.status !== "pending" || item.nextAttemptAt > now) continue;
      item.status = "claimed";
      claimed.push(item);
    }
    return claimed;
  }

  async complete(id: string): Promise<void> {
    const item = this.items.get(id);
    if (!item) throw new Error(`Outbox item ${id} not found.`);
    item.status = "delivered";
  }

  async fail(id: string, error: string, retryAfterMs = 1000): Promise<void> {
    const item = this.items.get(id);
    if (!item) throw new Error(`Outbox item ${id} not found.`);
    item.status = "pending";
    item.attempts += 1;
    item.error = error;
    item.nextAttemptAt = new Date(Date.now() + retryAfterMs);
  }

  async reclaim(staleBefore: Date): Promise<number> {
    let count = 0;
    for (const item of this.items.values()) {
      if (item.status !== "claimed") continue;
      // In-memory store has no claimed timestamp; treat all claimed as reclaimable
      // when staleBefore is provided by caller. For simplicity, reclaim if requested.
      item.status = "pending";
      item.nextAttemptAt = new Date();
      count += 1;
    }
    return count;
  }
}

export async function processOutbox(
  store: OutboxStore,
  handler: OutboxHandler,
  options: { batchSize?: number } = {},
): Promise<number> {
  const batchSize = options.batchSize ?? 10;
  const claimed = await store.claim(batchSize);
  for (const item of claimed) {
    try {
      await handler(item);
      await store.complete(item.id);
    } catch (error) {
      await store.fail(item.id, error instanceof Error ? error.message : String(error));
    }
  }
  return claimed.length;
}
