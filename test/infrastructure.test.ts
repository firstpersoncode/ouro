import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import YAML from "yaml";
import { validateConfig } from "../src/cli/config.js";
import { isPortFree } from "../src/cli/preflight.js";

for (const name of ["local.example.yaml", "production.example.yaml"]) {
  test(`${name} satisfies the configuration schema`, async () => {
    const raw = await readFile(
      path.resolve(process.cwd(), "infrastructure", "config", name),
      "utf8",
    );
    const config = validateConfig(YAML.parse(raw));
    assert.equal(config.integrations.slack.enabled, false);
    assert.equal(config.integrations.notion.enabled, false);
    assert.equal(config.integrations.grafana.enabled, false);
  });
}

test("dashboard port conflict is detected on 127.0.0.1", async () => {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    assert.equal(await isPortFree(address.port), false);
    assert.equal(await isPortFree(0), true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
