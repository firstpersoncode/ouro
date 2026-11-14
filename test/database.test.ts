import test from "node:test";
import assert from "node:assert/strict";
import { isExternalDatabaseBackupCapable } from "../src/store/database.js";

test("external backup capability requires a writable primary with WAL logging", () => {
  assert.equal(isExternalDatabaseBackupCapable({ inRecovery: false, walLevel: "replica" }), true);
  assert.equal(isExternalDatabaseBackupCapable({ inRecovery: false, walLevel: "logical" }), true);
  assert.equal(isExternalDatabaseBackupCapable({ inRecovery: false, walLevel: "minimal" }), false);
  assert.equal(isExternalDatabaseBackupCapable({ inRecovery: true, walLevel: "replica" }), false);
});
