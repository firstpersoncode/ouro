import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { startLocalPostgres } from "../support/local-postgres.js";

test("disposable local PostgreSQL fixture starts and stops without operator data", async () => {
  const fixture = await startLocalPostgres();
  try {
    const client = new pg.Client({ connectionString: fixture.connectionString });
    await client.connect();
    const result = await client.query<{ ok: number }>("SELECT 1 AS ok");
    assert.equal(result.rows[0]?.ok, 1);
    await client.end();
    assert.match(fixture.projectName, /^ouro-test-/);
    assert.ok(fixture.port > 0);
  } finally {
    await fixture.stop();
  }
});
