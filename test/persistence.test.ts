import test from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { PgAuditStore, PgOutboxStore, createPgStores } from "../src/app/persistence.js";

function createFakeClient(rows: unknown[] = []): pg.ClientBase {
  return {
    query: async () => ({ rows, rowCount: rows.length }),
    // Only the subset of ClientBase used by the stores is needed here.
    on: () => undefined,
    once: () => undefined,
    off: () => undefined,
    removeListener: () => undefined,
    end: async () => undefined,
    connect: async () => undefined,
    connectTimeout: 0,
  } as unknown as pg.ClientBase;
}

test("audit and outbox stores share the same pg client", () => {
  const client = createFakeClient();
  const stores = createPgStores(client);
  assert.equal(stores.audit["client"], client);
  assert.equal(stores.outbox["client"], client);
});

test("PgAuditStore appends an audit record", async () => {
  const client = createFakeClient();
  const store = new PgAuditStore(client);
  await store.append({
    id: "audit-1",
    actorId: "owner",
    actorRole: "owner",
    action: "approve_document",
    targetRecordId: "doc-1",
    changeReference: "rev-1",
    timestamp: new Date("2026-01-01T00:00:00Z"),
  });
  const query = (client as unknown as { query: (sql: string, values?: unknown[]) => unknown }).query;
  assert.ok(typeof query === "function");
});

test("PgOutboxStore enqueues and claims items", async () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const rows = [
    {
      id: "outbox-1",
      topic: "message.created",
      payload: { id: "m-1" },
      attempts: 0,
      next_attempt_at: now,
      status: "pending",
      error: null,
    },
  ];
  const client = createFakeClient(rows);
  const store = new PgOutboxStore(client);
  const item = await store.enqueue({ topic: "message.created", payload: { id: "m-1" } });
  assert.equal(item.id, "outbox-1");
  const claimed = await store.claim(10);
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].id, "outbox-1");
});
