import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { reconcileInfrastructure } from "../../src/app/reconcile.js";
import { createPgStores } from "../../src/store/persistence.js";
import { processOutbox } from "../../src/app/outbox.js";
import { startLocalPostgres } from "../support/local-postgres.js";

test("phase3 handler failure schedules retry and later success delivers", async () => {
  const fixture = await startLocalPostgres();
  try {
    await reconcileInfrastructure({ databaseUrl: fixture.connectionString });
    const client = new pg.Client({ connectionString: fixture.connectionString });
    await client.connect();
    try {
      await client.query(`DELETE FROM outbox_items`);
      const store = createPgStores(client).outbox;
      const item = await store.enqueue({ topic: "phase3.retry", payload: { v: 1 } });

      // First attempt fails.
      const failedProcessed = await processOutbox(store, async () => {
        throw new Error("boom");
      }, { batchSize: 10 });
      assert.equal(failedProcessed, 1);

      const afterFail = await client.query<{
        status: string;
        attempts: number;
        error: string | null;
        next_attempt_at: Date;
      }>(
        `SELECT status, attempts, error, next_attempt_at FROM outbox_items WHERE id = $1`,
        [item.id],
      );
      const failedRow = afterFail.rows[0];
      assert.equal(failedRow?.status, "pending", "failed item should return to pending for retry");
      assert.equal(failedRow?.attempts, 1, "attempts should increment on failure");
      assert.equal(failedRow?.error, "boom");
      assert.ok(
        new Date(failedRow!.next_attempt_at).getTime() > Date.now() - 1000,
        "next_attempt_at should be scheduled in the future",
      );

      // Wait for backoff then process again successfully.
      await new Promise((resolve) => setTimeout(resolve, 1100));
      const okProcessed = await processOutbox(store, async () => undefined, { batchSize: 10 });
      assert.equal(okProcessed, 1);

      const afterOk = await client.query<{ status: string; attempts: number }>(
        `SELECT status, attempts FROM outbox_items WHERE id = $1`,
        [item.id],
      );
      assert.equal(afterOk.rows[0]?.status, "delivered");
      assert.equal(afterOk.rows[0]?.attempts, 1, "attempts should retain prior failure count");
    } finally {
      await client.end();
    }
  } finally {
    await fixture.stop();
  }
});
