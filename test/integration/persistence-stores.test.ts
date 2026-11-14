import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { reconcileInfrastructure } from "../../src/app/reconcile.js";
import { createPgStores } from "../../src/store/persistence.js";
import { startLocalPostgres } from "../support/local-postgres.js";

test("real PgAuditStore and PgOutboxStore persist against PostgreSQL", async () => {
  const fixture = await startLocalPostgres();
  try {
    await reconcileInfrastructure({ databaseUrl: fixture.connectionString });

    const client = new pg.Client({ connectionString: fixture.connectionString });
    await client.connect();
    const stores = createPgStores(client);

    const auditId = randomUUID();
    await stores.audit.append({
      id: auditId,
      actorId: "actor-1",
      actorRole: "owner",
      action: "test.action",
      targetRecordId: "target-1",
      timestamp: new Date(),
    });

    const item = await stores.outbox.enqueue({ topic: "test.topic", payload: { value: 42 } });
    const claimed = await stores.outbox.claim(10);
    assert.equal(claimed.length, 1);
    assert.equal(claimed[0]?.id, item.id);

    const auditCount = await client.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM audit_events WHERE id = $1",
      [auditId],
    );
    assert.equal(Number(auditCount.rows[0]?.count), 1);

    const outboxCount = await client.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM outbox_items WHERE id = $1",
      [item.id],
    );
    assert.equal(Number(outboxCount.rows[0]?.count), 1);

    await client.end();
  } finally {
    await fixture.stop();
  }
});
