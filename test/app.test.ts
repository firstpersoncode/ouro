import test from "node:test";
import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import { startApi } from "../src/app/api.js";
import { startWorker } from "../src/app/worker.js";

async function apiUrl(server: import("node:http").Server, path: string): Promise<Response> {
  const address = server.address() as AddressInfo;
  return fetch(`http://127.0.0.1:${address.port}${path}`);
}

async function closeServer(server: import("node:http").Server): Promise<void> {
  // Node 18 keeps idle keep-alive connections open until explicitly closed.
  (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

test("API exposes health and readiness endpoints", async () => {
  const server = await startApi({ port: 0 });
  try {
    const health = await apiUrl(server, "/health");
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });

    const ready = await apiUrl(server, "/ready");
    assert.equal(ready.status, 200);
    assert.equal((await ready.json()).status, "not-ready");
  } finally {
    await closeServer(server);
  }
});

test("API rejects unknown routes with the common error format", async () => {
  const server = await startApi({ port: 0 });
  try {
    const response = await apiUrl(server, "/api/no-such-route");
    assert.equal(response.status, 404);
    const body = await response.json();
    assert.equal(body.error.code, "not_found");
    assert.match(body.error.message, /No route for GET/);
  } finally {
    await closeServer(server);
  }
});

import { createAuthenticator } from "../src/app/auth.js";

test("worker starts and stops cleanly", () => {
  const handle = startWorker({ intervalMs: 5 });
  handle.stop();
  handle.stop();
});

test("protected route requires authentication", async () => {
  const authenticator = createAuthenticator({ ownerToken: "owner-secret" });
  const server = await startApi({ port: 0, authenticator });
  try {
    const unauthed = await apiUrl(server, "/me");
    assert.equal(unauthed.status, 401);

    const authed = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/me`, {
      headers: { Authorization: "Bearer owner-secret" },
    });
    assert.equal(authed.status, 200);
    assert.equal((await authed.json()).role, "owner");
  } finally {
    await closeServer(server);
  }
});
