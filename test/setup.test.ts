import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import YAML from "yaml";
import { localFallbackConfig } from "../src/cli/config.js";
import { runSetup } from "../src/cli/setup.js";

test("enabled non-interactive integration requires existing secret material before machine changes", async () => {
  const sandbox = await mkdtemp(path.join(tmpdir(), "ouro-setup-test-"));
  const deploymentRoot = path.join(sandbox, "installation");
  const config = localFallbackConfig("local", "owner@example.com");
  config.deploymentRoot = deploymentRoot;
  config.integrations.grafana = {
    enabled: true,
    url: "https://grafana.client.example.com",
    alertCallback: false,
  };
  const configPath = path.join(sandbox, "input.yaml");
  await writeFile(configPath, YAML.stringify(config));
  await assert.rejects(
    () => runSetup({ config: configPath, nonInteractive: true }),
    /grafana is enabled.*grafana\.env/,
  );
  assert.equal(existsSync(path.join(deploymentRoot, "config")), false);
  assert.equal(existsSync(path.join(deploymentRoot, "data")), false);
});
