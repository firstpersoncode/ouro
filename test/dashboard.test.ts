import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { createMemoryDashboardStore } from "../src/store/dashboardStore.js";
import { startApi } from "../src/app/api.js";
import { createAuthenticator } from "../src/app/auth.js";

async function apiUrl(server: import("node:http").Server, pathName: string): Promise<Response> {
  const address = server.address() as AddressInfo;
  return fetch(`http://127.0.0.1:${address.port}${pathName}`);
}

test("API serves the built dashboard and exposes dashboard data", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "ouro-dashboard-test-"));
  await writeFile(path.join(directory, "index.html"), "<!doctype html><html><body>dashboard</body></html>");

  const authenticator = createAuthenticator({ ownerToken: "owner-secret" });
  const server = await startApi({ port: 0, authenticator, dashboardDir: directory, dashboardStore: createMemoryDashboardStore() });
  try {
    const dashboard = await apiUrl(server, "/");
    assert.equal(dashboard.status, 200);
    assert.match(await dashboard.text(), /dashboard/);

    const port = (server.address() as AddressInfo).port;
    const headers = { Authorization: "Bearer owner-secret" };
    const status = await fetch(`http://127.0.0.1:${port}/api/status`, { headers });
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), {
      database: "not-configured",
      documents: 0,
      conversations: 0,
      migrations: 0,
    });

    const documents = await fetch(`http://127.0.0.1:${port}/api/documents`, { headers });
    assert.equal(documents.status, 200);
    assert.deepEqual(await documents.json(), []);

    const conversations = await fetch(`http://127.0.0.1:${port}/api/conversations`, { headers });
    assert.equal(conversations.status, 200);
    assert.deepEqual(await conversations.json(), []);
  } finally {
    (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});