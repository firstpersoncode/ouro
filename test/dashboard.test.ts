import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { createMemoryDashboardStore } from "../src/app/dashboardStore.js";
import { startApi } from "../src/app/api.js";

async function apiUrl(server: import("node:http").Server, pathName: string): Promise<Response> {
  const address = server.address() as AddressInfo;
  return fetch(`http://127.0.0.1:${address.port}${pathName}`);
}

test("API serves the built dashboard and exposes dashboard data", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "ouro-dashboard-test-"));
  await writeFile(path.join(directory, "index.html"), "<!doctype html><html><body>dashboard</body></html>");

  const server = await startApi({ port: 0, dashboardDir: directory, dashboardStore: createMemoryDashboardStore() });
  try {
    const dashboard = await apiUrl(server, "/");
    assert.equal(dashboard.status, 200);
    assert.match(await dashboard.text(), /dashboard/);

    const status = await apiUrl(server, "/api/status");
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), {
      database: "not-configured",
      documents: 0,
      conversations: 0,
      migrations: 0,
    });

    const documents = await apiUrl(server, "/api/documents");
    assert.equal(documents.status, 200);
    assert.deepEqual(await documents.json(), []);

    const conversations = await apiUrl(server, "/api/conversations");
    assert.equal(conversations.status, 200);
    assert.deepEqual(await conversations.json(), []);
  } finally {
    (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
