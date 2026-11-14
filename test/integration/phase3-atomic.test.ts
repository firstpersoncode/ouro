import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { reconcileInfrastructure } from "../../src/app/reconcile.js";
import { createPgStores } from "../../src/store/persistence.js";
import { withTransaction } from "../../src/store/migrations.js";
import { AuditRecorder } from "../../src/app/audit.js";
import { startLocalPostgres } from "../support/local-postgres.js";

const STATE_TABLE = "phase3_state_records";

async function resetTables(client: pg.Client) {
  await client.query(`DROP TABLE IF EXISTS ${STATE_TABLE}`);
  await client.query(
    `CREATE TABLE ${STATE_TABLE} (id uuid PRIMARY KEY, value text NOT NULL)`,
  );
  await client.query(`DELETE FROM audit_events`);
  await client.query(`DELETE FROM outbox_items`);
}

async function counts(client: pg.Client, token: string) {
  const s = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM ${STATE_TABLE} WHERE value = $1`,
    [token],
  );
  const a = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM audit_events WHERE action = 'phase3.atomic' AND target_record_id = $1`,
    [token],
  );
  const o = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM outbox_items WHERE topic = 'phase3.atomic' AND payload->>'run' = $1`,
    [token],
  );
  return {
    state: Number(s.rows[0]?.c ?? 0),
    audit: Number(a.rows[0]?.c ?? 0),
    outbox: Number(o.rows[0]?.c ?? 0),
  };
}

async function performAtomic(
  client: pg.Client,
  token: string,
  throwAfter: number,
): Promise<void> {
  const stores = createPgStores(client);
  const recorder = new AuditRecorder(stores.audit);
  const stateId = randomUUID();
  await withTransaction(client, async () => {
    await client.query(`INSERT INTO ${STATE_TABLE} (id, value) VALUES ($1, $2)`, [
      stateId,
      token,
    ]);
    if (throwAfter === 0) throw new Error("injected failure after state write");
    await recorder.record({
      actorId: "actor-1",
      actorRole: "owner",
      action: "phase3.atomic",
      targetRecordId: token,
      metadata: { run: token },
    });
    if (throwAfter === 1) throw new Error("injected failure after audit append");
    await stores.outbox.enqueue({ topic: "phase3.atomic", payload: { run: token } });
    if (throwAfter === 2) throw new Error("injected failure after outbox enqueue");
  });
}

test("phase3 atomic commit persists state, audit and outbox together", async () => {
  const fixture = await startLocalPostgres();
  try {
    await reconcileInfrastructure({ databaseUrl: fixture.connectionString });
    const client = new pg.Client({ connectionString: fixture.connectionString });
    await client.connect();
    try {
      await resetTables(client);
      const token = `run-${randomUUID()}`;
      await performAtomic(client, token, -1);
      const c = await counts(client, token);
      assert.equal(c.state, 1, "state row should commit");
      assert.equal(c.audit, 1, "audit row should commit");
      assert.equal(c.outbox, 1, "outbox row should commit");
      const outboxRow = await client.query<{ status: string }>(
        `SELECT status FROM outbox_items WHERE topic = 'phase3.atomic' AND payload->>'run' = $1`,
        [token],
      );
      assert.equal(outboxRow.rows[0]?.status, "pending");
    } finally {
      await client.end();
    }
  } finally {
    await fixture.stop();
  }
});

test("phase3 injected failure rolls back state, audit and outbox", async () => {
  const fixture = await startLocalPostgres();
  try {
    await reconcileInfrastructure({ databaseUrl: fixture.connectionString });
    const client = new pg.Client({ connectionString: fixture.connectionString });
    await client.connect();
    try {
      for (const throwAfter of [0, 1, 2]) {
        await resetTables(client);
        const token = `run-${randomUUID()}`;
        await assert.rejects(
          () => performAtomic(client, token, throwAfter),
          /injected failure/,
        );
        const c = await counts(client, token);
        assert.equal(c.state, 0, `state should roll back (throwAfter=${throwAfter})`);
        assert.equal(c.audit, 0, `audit should roll back (throwAfter=${throwAfter})`);
        assert.equal(c.outbox, 0, `outbox should roll back (throwAfter=${throwAfter})`);
      }
    } finally {
      await client.end();
    }
  } finally {
    await fixture.stop();
  }
});
