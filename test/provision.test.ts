import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { localFallbackConfig } from "../src/config.js";
import { provisionOuro } from "../src/provision.js";

test("external database provisioning creates no local service and preserves secrets on retry", async () => {
  const deploymentRoot = await mkdtemp(path.join(tmpdir(), "ouro-provision-test-"));
  const config = localFallbackConfig("production", "owner@example.com");
  config.deploymentRoot = deploymentRoot;
  config.database = {
    mode: "external",
    host: "db.internal.example.com",
    port: 5432,
    name: "ouro",
    user: "ouro",
    tls: true,
  };
  const first = await provisionOuro(config, { databasePassword: "external-secret" });
  assert.deepEqual(first.servicesStarted, []);
  assert.deepEqual(first.createdSecrets, ["database.env"]);
  assert.equal(first.existingInstall, false);
  assert.ok(first.notes.some((note) => note.includes("no local database service")));

  const secretPath = path.join(deploymentRoot, "config", "secrets", "database.env");
  const original = await readFile(secretPath, "utf8");
  const second = await provisionOuro(config);
  assert.equal(second.existingInstall, true);
  assert.deepEqual(second.createdSecrets, []);
  assert.equal(await readFile(secretPath, "utf8"), original);
  assert.match(original, /PGPASSWORD=external-secret/);
  assert.match(original, /PGHOST=db\.internal\.example\.com/);
});
