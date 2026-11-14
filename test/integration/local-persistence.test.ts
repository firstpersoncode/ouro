import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { reconcileInfrastructure } from "../../src/app/reconcile.js";
import { startLocalPostgres } from "../support/local-postgres.js";

test("seeded local PostgreSQL data survives reconciliation and service replacement", async () => {
  const projectName = `ouro-test-persist-${process.pid}-${Date.now()}`;
  const fixture = await startLocalPostgres({ projectName });
  try {
    await reconcileInfrastructure({ databaseUrl: fixture.connectionString });

    const client = new pg.Client({ connectionString: fixture.connectionString });
    await client.connect();
    const id = randomUUID();
    await client.query(
      "INSERT INTO audit_events (id, actor_id, actor_role, action, occurred_at) VALUES ($1, $2, $3, $4, now())",
      [id, "tester", "owner", "seed"],
    );
    await client.end();

    await reconcileInfrastructure({ databaseUrl: fixture.connectionString });

    const check = new pg.Client({ connectionString: fixture.connectionString });
    await check.connect();
    const before = await check.query<{ id: string }>(
      "SELECT id FROM audit_events WHERE id = $1",
      [id],
    );
    assert.equal(before.rows.length, 1);
    await check.end();

    await fixture.stop({ removeVolumes: false });

    const restarted = await startLocalPostgres({ projectName });
    try {
      const restartedClient = new pg.Client({ connectionString: restarted.connectionString });
      await restartedClient.connect();
      const after = await restartedClient.query<{ id: string }>(
        "SELECT id FROM audit_events WHERE id = $1",
        [id],
      );
      assert.equal(after.rows.length, 1);
      const history = await restartedClient.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations",
      );
      assert.ok(Number(history.rows[0]?.count) > 0);
      await restartedClient.end();
    } finally {
      await restarted.stop({ removeVolumes: true });
    }
  } finally {
    await fixture.stop({ removeVolumes: true }).catch(() => undefined);
  }
});
