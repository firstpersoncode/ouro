import test from "node:test";
import assert from "node:assert/strict";
import { createAuthenticator } from "../src/app/auth.js";

test("bearer token authentication maps the expected actor role", () => {
  const authenticator = createAuthenticator({
    ownerToken: "owner-secret",
    workerToken: "worker-secret",
    integrationToken: "integration-secret",
  });
  assert.deepEqual(authenticator.authenticate({ authorization: "Bearer owner-secret" }), {
    id: "owner",
    role: "owner",
    name: "owner",
  });
  assert.deepEqual(authenticator.authenticate({ authorization: "Bearer worker-secret" }), {
    id: "worker",
    role: "worker",
    name: "worker",
  });
  assert.deepEqual(authenticator.authenticate({ authorization: "Bearer integration-secret" }), {
    id: "integration",
    role: "integration",
    name: "integration",
  });
});

test("unauthenticated or malformed bearer tokens are rejected", () => {
  const authenticator = createAuthenticator({ ownerToken: "owner-secret" });
  assert.equal(authenticator.authenticate({}), null);
  assert.equal(authenticator.authenticate({ authorization: "Basic owner-secret" }), null);
  assert.equal(authenticator.authenticate({ authorization: "Bearer wrong" }), null);
});
