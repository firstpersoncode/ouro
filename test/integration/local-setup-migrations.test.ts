import test from "node:test";
import assert from "node:assert/strict";
import { validateConfig } from "../../src/cli/config.js";
import { runSetupMigrations } from "../../src/app/provisioning.js";
import {
  makeTempDirs,
  writeLocalConfigEnv,
  startLocalPostgres,
  stopLocalPostgres,
  dockerExecPsql,
} from "../support/postgres.js";

test("local setup migration runner applies all migrations on first run and none on second run", async () => {
  const { configDir, dataDir } = makeTempDirs("ouro-local-setup-");
  const projectName = `ouro-local-setup-${Date.now()}`;
  writeLocalConfigEnv(configDir, dataDir);
  startLocalPostgres(projectName, configDir, dataDir);
  try {
    const config = validateConfig({
      version: 1,
      environment: "local",
      deploymentRoot: configDir.replace(/\/config$/, ""),
      owner: { email: "owner@example.com" },
      dashboard: { domain: null, port: 26925 },
      database: { mode: "local", name: "ouro", user: "ouro", image: "postgres:16-alpine" },
      storage: { mode: "local", quotaMB: 10240 },
      integrations: {
        slack: { enabled: false, socketMode: true, publicAlertChannels: false },
        notion: { enabled: false },
        grafana: { enabled: false, alertCallback: false },
      },
      hermes: { dataDir: "hermes" },
    });

    const first = await runSetupMigrations(config, {
      infrastructurePath: "infrastructure/compose/docker-compose.yaml",
    });
    assert.ok(first.length >= 1, "first run should apply migrations");

    const second = await runSetupMigrations(config, {
      infrastructurePath: "infrastructure/compose/docker-compose.yaml",
    });
    assert.deepEqual(second, [], "second run should apply no migrations");

    const historyCount = dockerExecPsql(projectName, configDir, "SELECT count(*) FROM drizzle.__drizzle_migrations;")
      .trim();
    assert.ok(Number(historyCount) > 0);
  } finally {
    stopLocalPostgres(projectName, configDir);
  }
});
