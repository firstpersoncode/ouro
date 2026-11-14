import test from "node:test";
import assert from "node:assert/strict";
import {
  DASHBOARD_DEFAULT_PORT,
  dashboardAddress,
  localFallbackConfig,
  parseEnvironment,
  validateConfig,
} from "../src/cli/config.js";
import { generateInternalSecret } from "../src/cli/secrets.js";
import { writeSecretFile } from "../src/cli/secrets.js";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("local fallback matches documented dashboard and database defaults", () => {
  const config = validateConfig(localFallbackConfig("local", "owner@example.com"));
  assert.equal(config.dashboard.port, DASHBOARD_DEFAULT_PORT);
  assert.equal(config.dashboard.domain, null);
  assert.equal(config.database.mode, "local");
  assert.equal(dashboardAddress(config), "http://127.0.0.1:26925");
  assert.equal(config.integrations.slack.enabled, false);
  assert.equal(config.integrations.slack.socketMode, true);
  assert.equal(config.integrations.slack.publicAlertChannels, false);
});

test("public dashboard address uses HTTPS domain", () => {
  const config = localFallbackConfig("production", "owner@example.com");
  config.dashboard.domain = "ouro.example.com";
  assert.equal(dashboardAddress(config), "https://ouro.example.com");
});

test("interactive environment answers are validated", () => {
  assert.equal(parseEnvironment("local"), "local");
  assert.equal(parseEnvironment(" Production "), "production");
  assert.throws(() => parseEnvironment("staging"), /Environment must be local or production/);
});

test("validation rejects Grafana enabled without a URL", () => {
  const config = localFallbackConfig("local", "owner@example.com");
  config.integrations.grafana.enabled = true;
  assert.throws(() => validateConfig(config), /grafana\.url/);
});

test("validation rejects a public alert callback without Grafana", () => {
  const config = localFallbackConfig("local", "owner@example.com");
  config.integrations.grafana.alertCallback = true;
  assert.throws(() => validateConfig(config), /alertCallback/);
});

test("validation rejects empty owner identity and invalid dashboard port", () => {
  const config = localFallbackConfig("local", "invalid") as ReturnType<typeof localFallbackConfig>;
  config.dashboard.port = 80;
  assert.throws(() => validateConfig(config), /owner\.email/);
  assert.throws(() => validateConfig(config), /dashboard\.port/);
});

test("external database mode requires a host", () => {
  const config = localFallbackConfig("production", "owner@example.com");
  config.database = {
    mode: "external",
    host: "",
    port: 5432,
    name: "ouro",
    user: "ouro",
    tls: true,
  };
  assert.throws(() => validateConfig(config), /database\.host/);
});

test("generated internal secrets are distinct and sufficiently long", () => {
  const first = generateInternalSecret();
  const second = generateInternalSecret();
  assert.equal(first.length, 43);
  assert.equal(second.length, 43);
  assert.notEqual(first, second);
});

test("backup retention and Slack channel mapping are validated", () => {
  const config = localFallbackConfig("local", "owner@example.com");
  config.backup = { retentionDays: 0 };
  assert.throws(() => validateConfig(config), /backup\.retentionDays/);

  const configWithBadBackupType = localFallbackConfig("local", "owner@example.com") as unknown as {
    backup: string;
  };
  configWithBadBackupType.backup = "invalid";
  assert.throws(() => validateConfig(configWithBadBackupType), /backup must be a mapping/);

  const configWithMapping = localFallbackConfig("local", "owner@example.com");
  configWithMapping.integrations.slack.channelMapping = ["C1", ""];
  assert.throws(() => validateConfig(configWithMapping), /channelMapping/);
});

test("secret files are mode 0600 and re-runs preserve existing values", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "ouro-cli-test-"));
  const first = await writeSecretFile(root, "database.env", {
    POSTGRES_DB: "ouro",
    POSTGRES_PASSWORD: "initial-secret",
  });
  assert.equal(first.created, true);
  assert.equal((await stat(first.path)).mode & 0o777, 0o600);
  const second = await writeSecretFile(root, "database.env", {
    POSTGRES_DB: "changed",
    POSTGRES_PASSWORD: "replacement-must-not-happen",
  });
  assert.equal(second.created, false);
  const contents = await readFile(first.path, "utf8");
  assert.match(contents, /POSTGRES_PASSWORD=initial-secret/);
  assert.doesNotMatch(contents, /replacement-must-not-happen/);
});
