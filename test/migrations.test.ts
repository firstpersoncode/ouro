import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

test("drizzle migration creates the required tables", async () => {
  const sql = await readFile(path.resolve(process.cwd(), "drizzle", "0000_initial.sql"), "utf8");
  for (const table of ["audit_events", "outbox_items", "documents", "conversations"]) {
    assert.match(sql, new RegExp(`CREATE TABLE .*${table}`));
  }
});
