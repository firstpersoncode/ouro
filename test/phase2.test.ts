import test from "node:test";
import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import { createAuthenticator } from "../src/app/auth.js";
import { createMemorySessionStore } from "../src/store/sessions.js";
import { startApi } from "../src/app/api.js";

async function closeServer(server: import("node:http").Server): Promise<void> {
  (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

test("Phase 2: canonical reads require owner", async () => {
  const authenticator = createAuthenticator({ ownerToken: "owner-secret", workerToken: "worker-secret" });
  const server = await startApi({ port: 0, authenticator });
  try {
    const port = (server.address() as AddressInfo).port;
    const unauthed = await fetch(`http://127.0.0.1:${port}/api/status`);
    assert.equal(unauthed.status, 401);
    const worker = await fetch(`http://127.0.0.1:${port}/api/status`, { headers: { Authorization: "Bearer worker-secret" } });
    assert.equal(worker.status, 403);
    const owner = await fetch(`http://127.0.0.1:${port}/api/status`, { headers: { Authorization: "Bearer owner-secret" } });
    assert.equal(owner.status, 200);
  } finally {
    await closeServer(server);
  }
});

test("Phase 2: owner login creates session and logout revokes it", async () => {
  const authenticator = createAuthenticator({ ownerToken: "owner-secret" });
  const server = await startApi({ port: 0, authenticator, sessionStore: createMemorySessionStore() });
  try {
    const port = (server.address() as AddressInfo).port;
    const login = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "owner-secret" }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie");
    assert.ok(cookie?.includes("ouro_session="));
    const session = await fetch(`http://127.0.0.1:${port}/api/auth/session`, {
      headers: { Cookie: cookie!.split(";")[0] },
    });
    assert.equal(session.status, 200);
    const logout = await fetch(`http://127.0.0.1:${port}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: cookie!.split(";")[0] },
    });
    assert.equal(logout.status, 204);
    const after = await fetch(`http://127.0.0.1:${port}/api/auth/session`, {
      headers: { Cookie: cookie!.split(";")[0] },
    });
    assert.equal(after.status, 401);
  } finally {
    await closeServer(server);
  }
});

test("Phase 2: login rejects invalid credentials and malformed bodies", async () => {
  const authenticator = createAuthenticator({ ownerToken: "owner-secret" });
  const server = await startApi({ port: 0, authenticator });
  try {
    const port = (server.address() as AddressInfo).port;
    const invalid = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "wrong" }),
    });
    assert.equal(invalid.status, 401);
    const malformed = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    assert.equal(malformed.status, 400);
    const wrongType = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "token=owner-secret",
    });
    assert.equal(wrongType.status, 415);
  } finally {
    await closeServer(server);
  }
});

test("Phase 2: /ready reports not-ready on database failure", async () => {
  const server = await startApi({ port: 0, dashboardStore: { status: async () => { throw new Error("db down"); }, listDocuments: async () => [], listConversations: async () => [] } });
  try {
    const port = (server.address() as AddressInfo).port;
    const ready = await fetch(`http://127.0.0.1:${port}/ready`);
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), { status: "not-ready", checks: { database: "not-ready" } });
  } finally {
    await closeServer(server);
  }
});