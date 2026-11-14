import test from "node:test";
import assert from "node:assert/strict";
import { AuditRecorder, InMemoryAuditStore } from "../src/app/audit.js";
import { InMemoryOutboxStore, processOutbox } from "../src/app/outbox.js";
import { startWorker } from "../src/app/worker.js";

test("worker can process the outbox", async () => {
  const store = new InMemoryOutboxStore();
  await store.enqueue({ topic: "message.created", payload: { id: "m-1" } });
  const delivered: string[] = [];
  const handle = startWorker({
    intervalMs: 1,
    outboxStore: store,
    outboxHandler: async (item) => {
      delivered.push(item.id);
    },
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const started = Date.now();
      const check = () => {
        if (delivered.length > 0) resolve();
        else if (Date.now() - started > 1000) reject(new Error("outbox not processed"));
        else setTimeout(check, 5);
      };
      check();
    });
  } finally {
    handle.stop();
  }
  assert.equal(delivered.length, 1);
});

test("audit records persist actor, action, target and timestamp", async () => {
  const store = new InMemoryAuditStore();
  const recorder = new AuditRecorder(store);
  const record = await recorder.record({
    actorId: "owner",
    actorRole: "owner",
    action: "approve_document",
    targetRecordId: "doc-1",
    changeReference: "revision-3",
  });
  assert.equal(store.records.length, 1);
  assert.equal(store.records[0], record);
  assert.equal(record.actorId, "owner");
  assert.equal(record.action, "approve_document");
  assert.equal(record.targetRecordId, "doc-1");
  assert.ok(record.timestamp instanceof Date);
});

test("outbox items are delivered and failures are retried", async () => {
  const store = new InMemoryOutboxStore();
  const item = await store.enqueue({ topic: "message.created", payload: { id: "m-1" } });
  let attempts = 0;
  const delivered = await processOutbox(store, async (_claimed) => {
    attempts += 1;
    if (attempts === 1) throw new Error("temporary failure");
  });
  assert.equal(delivered, 1);
  assert.equal(attempts, 1);
  assert.equal(item.status, "pending");
  assert.equal(item.attempts, 1);
  assert.equal(item.error, "temporary failure");

  const second = await processOutbox(store, async () => undefined);
  assert.equal(second, 0); // The item is scheduled for retry later, not immediately.

  // Simulate a later retry without waiting for the default backoff.
  await store.fail(item.id, "temporary failure", 0);
  const processed = await processOutbox(store, async () => undefined, { batchSize: 1 });
  assert.equal(processed, 1);
  assert.equal(item.status, "delivered");
});
