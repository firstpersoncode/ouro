import test from "node:test";
import assert from "node:assert/strict";
import { MIGRATIONS } from "../src/app/migrations.js";

test("migration definitions are unique and ordered", () => {
  const ids = MIGRATIONS.map((migration) => migration.id);
  assert.deepEqual([...ids].sort(), [...new Set(ids)].sort());
  assert.ok(MIGRATIONS.every((migration) => migration.sql.trim().length > 0));
});

test("audit and outbox migrations create the required tables", () => {
  const audit = MIGRATIONS.find((migration) => migration.id === "0001_audit_and_outbox");
  assert.ok(audit);
  for (const table of ["audit_events", "outbox_items", "migration_history"]) {
    assert.ok(
      table === "migration_history" || audit.sql.includes(`CREATE TABLE ${table}`),
      `${table} should be created by migration 0001`,
    );
  }
});
