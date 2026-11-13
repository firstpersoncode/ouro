import test from "node:test";
import assert from "node:assert/strict";
import { validateConfig } from "../../src/config.js";
import type { OuroConfig } from "../../src/config.js";
import { validateExternalDatabase } from "../../src/database.js";
import { MIGRATIONS } from "../../src/app/migrations.js";
import { runSetupMigrations } from "../../src/app/provisioning.js";
import { startLocalPostgres } from "../support/local-postgres.js";

function externalConfig(host: string, port: number, name: string, user: string) {
  return validateConfig({
    version: 1,
    environment: "local",
    deploymentRoot: ".ouro-local",
    owner: { email: "owner@example.com" },
    dashboard: { domain: null, port: 26925 },
    database: { mode: "external", host, port, name, user, tls: false },
    storage: { mode: "local", quotaMB: 10240 },
    integrations: {
      slack: { enabled: false, socketMode: true, publicAlertChannels: false },
      notion: { enabled: false },
      grafana: { enabled: false, alertCallback: false },
    },
    hermes: { dataDir: "hermes" },
  });
}

test("external PostgreSQL validates, migrates on first run, and applies none on second run", async () => {
  const fixture = await startLocalPostgres();
  try {
    const config = externalConfig(
      fixture.host,
      fixture.port,
      fixture.database,
      fixture.user,
    );
    const validation = await validateExternalDatabase(
      config.database as Extract<OuroConfig["database"], { mode: "external" }>,
      fixture.password,
    );
    assert.ok(validation.version.startsWith("16."));
    assert.equal(validation.canCreate, true);
    assert.equal(validation.backupCapability.backupCapable, true);

    const first = await runSetupMigrations(config, {
      infrastructurePath: "",
      databasePassword: fixture.password,
    });
    assert.equal(first.length, MIGRATIONS.length);

    const second = await runSetupMigrations(config, {
      infrastructurePath: "",
      databasePassword: fixture.password,
    });
    assert.deepEqual(second, []);
  } finally {
    await fixture.stop();
  }
});
