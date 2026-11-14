import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { reconcileInfrastructure } from "../../src/app/reconcile.js";
import { createPgStores } from "../../src/store/persistence.js";
import { processOutbox } from "../../src/app/outbox.js";
import { startLocalPostgres } from "../support/local-postgres.js";

test("phase3 reclaimed interrupted item is delivered on subsequent processing", async () => {
  const fixture = await startLocalPostgres();
  try {
    await reconcileInfrastructure({ databaseUrl: fixture.connectionString });
    const client = new pg.Client({ connectionString: fixture.connectionString });
    await client.connect();
    try {
      await client.query(`DELETE FROM outbox_items`);
      const store = createPgStores(client).outbox;
      const item = await store.enqueue({ topic: "phase3.reclaim", payload: { v: 1 } });

      // Simulate a worker claiming the item then being interrupted (no complete).
      const claimed = await store.claim(10);
      assert.equal(claimed.length, 1);
      assert.equal(claimed[0]?.id, item.id);

      const beforeReclaim = await client.query<{ status: string }>(
        `SELECT status FROM outbox_items WHERE id = $1`,
        [item.id],
      );
      assert.equal(beforeReclaim.rows[0]?.status, "claimed");

      // Reclaim stale claimed work (threshold in the future so this claim qualifies).
      const reclaimed = await store.reclaim(new Date(Date.now() + 60_000));
      assert.equal(reclaimed, 1);

      const afterReclaim = await client.query<{ status: string }>(
        `SELECT status FROM outbox_items WHERE id = $1`,
        [item.id],
      );
      assert.equal(afterReclaim.rows[0]?.status, "pending");

      // Subsequent processing delivers it.
      const processed = await processOutbox(store, async () => undefined, { batchSize: 10 });
      assert.equal(processed, 1);

      const final = await client.query<{ status: string }>(
        `SELECT status FROM outbox_items WHERE id = $1`,
        [item.id],
      );
      assert.equal(final.rows[0]?.status, "delivered");
    } finally {
      await client.end();
    }
  } finally {
    await fixture.stop();
  }
});

test("phase3 reclaim does not touch non-stale or non-claimed items", async () => {
  const fixture = await startLocalPostgres();
  try {
    await reconcileInfrastructure({ databaseUrl: fixture.connectionString });
    const client = new pg.Client({ connectionString: fixture.connectionString });
    await client.connect();
    try {
      await client.query(`DELETE FROM outbox_items`);
      const store = createPgStores(client).outbox;
      const pendingItem = await store.enqueue({ topic: "phase3.reclaim.pending", payload: { v: 1 } });

      // Threshold in the past: a freshly claimed item should NOT be reclaimed.
      const claimed = await store.claim(10);
      assert.equal(claimed.length, 1);
      const reclaimed = await store.reclaim(new Date(Date.now() - 60_000));
      assert.equal(reclaimed, 0);

      const row = await client.query<{ status: string }>(
        `SELECT status FROM outbox_items WHERE id = $1`,
        [claimed[0]!.id],
      );
      assert.equal(row.rows[0]?.status, "claimed");
    } finally {
      await client.end();
    }
  } finally {
    await fixture.stop();
  }
});
