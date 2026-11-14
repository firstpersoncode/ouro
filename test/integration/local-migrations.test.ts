import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { reconcileInfrastructure } from "../../src/app/reconcile.js";
import { startLocalPostgres } from "../support/local-postgres.js";

test("local PostgreSQL applies all migrations on first run and none on second run", async () => {
  const fixture = await startLocalPostgres();
  try {
    const first = await reconcileInfrastructure({ databaseUrl: fixture.connectionString });
    assert.equal(first.appliedMigrations.length, 3);
    assert.deepEqual([...first.appliedMigrations].sort(), ["0000_initial", "0001_constraints", "0002_lazy_lilandra"]);

    const second = await reconcileInfrastructure({ databaseUrl: fixture.connectionString });
    assert.deepEqual(second.appliedMigrations, []);

    const client = new pg.Client({ connectionString: fixture.connectionString });
    await client.connect();
    const history = await client.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations",
    );
    assert.equal(Number(history.rows[0]?.count), 3);
    await client.end();
  } finally {
    await fixture.stop();
  }
});
