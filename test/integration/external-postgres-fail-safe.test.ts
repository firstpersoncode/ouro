import test from "node:test";
import assert from "node:assert/strict";
import { validateConfig } from "../../src/cli/config.js";
import type { OuroConfig } from "../../src/cli/config.js";
import { validateExternalDatabase } from "../../src/store/database.js";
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

test("external PostgreSQL connection failures make no changes and do not fall back", async () => {
  const fixture = await startLocalPostgres();
  try {
    const config = externalConfig(
      fixture.host,
      fixture.port,
      fixture.database,
      fixture.user,
    );
    await assert.rejects(() =>
      validateExternalDatabase(
        config.database as Extract<OuroConfig["database"], { mode: "external" }>,
        "definitely-wrong-password",
      ),
    );

    const badPortConfig = externalConfig(
      fixture.host,
      fixture.port + 1,
      fixture.database,
      fixture.user,
    );
    await assert.rejects(() =>
      validateExternalDatabase(
        badPortConfig.database as Extract<OuroConfig["database"], { mode: "external" }>,
        fixture.password,
      ),
    );
    await assert.rejects(() =>
      runSetupMigrations(badPortConfig, {
        infrastructurePath: "",
        databasePassword: fixture.password,
      }),
    );
  } finally {
    await fixture.stop();
  }
});
