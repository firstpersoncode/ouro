import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { MIGRATIONS } from "../../src/app/migrations.js";
import { reconcileInfrastructure } from "../../src/app/reconcile.js";
import { startLocalPostgres } from "../support/local-postgres.js";

test("local PostgreSQL applies all migrations on first run and none on second run", async () => {
  const fixture = await startLocalPostgres();
  try {
    const first = await reconcileInfrastructure({ databaseUrl: fixture.connectionString });
    assert.equal(first.appliedMigrations.length, MIGRATIONS.length);
    assert.deepEqual([...first.appliedMigrations].sort(), MIGRATIONS.map((m) => m.id).sort());

    const second = await reconcileInfrastructure({ databaseUrl: fixture.connectionString });
    assert.deepEqual(second.appliedMigrations, []);

    const client = new pg.Client({ connectionString: fixture.connectionString });
    await client.connect();
    const history = await client.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM migration_history",
    );
    assert.equal(Number(history.rows[0]?.count), MIGRATIONS.length);
    await client.end();
  } finally {
    await fixture.stop();
  }
});
