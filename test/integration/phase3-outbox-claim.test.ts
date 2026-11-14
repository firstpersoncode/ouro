import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { reconcileInfrastructure } from "../../src/app/reconcile.js";
import { createPgStores } from "../../src/store/persistence.js";
import { startLocalPostgres } from "../support/local-postgres.js";

test("phase3 concurrent claim allows only one active claimant", async () => {
  const fixture = await startLocalPostgres();
  try {
    await reconcileInfrastructure({ databaseUrl: fixture.connectionString });

    const clientA = new pg.Client({ connectionString: fixture.connectionString });
    const clientB = new pg.Client({ connectionString: fixture.connectionString });
    await clientA.connect();
    await clientB.connect();
    try {
      // Clean slate
      await clientA.query(`DELETE FROM outbox_items`);

      const storeA = createPgStores(clientA).outbox;
      const storeB = createPgStores(clientB).outbox;

      const item = await storeA.enqueue({ topic: "phase3.claim", payload: { v: 1 } });

      const [claimedA, claimedB] = await Promise.all([
        storeA.claim(10),
        storeB.claim(10),
      ]);

      const total = claimedA.length + claimedB.length;
      assert.equal(total, 1, `expected exactly one claim across both consumers, got ${total}`);

      const winnerId =
        claimedA.length === 1 ? claimedA[0]?.id : claimedB[0]?.id;
      assert.equal(winnerId, item.id);

      // The underlying row must be in claimed state.
      const row = await clientA.query<{ status: string }>(
        `SELECT status FROM outbox_items WHERE id = $1`,
        [item.id],
      );
      assert.equal(row.rows[0]?.status, "claimed");
    } finally {
      await clientA.end();
      await clientB.end();
    }
  } finally {
    await fixture.stop();
  }
});
