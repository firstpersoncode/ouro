import test from "node:test";
import assert from "node:assert/strict";
import {
  slackCapabilitiesFromScopes,
  validateGrafanaConnection,
  validateIntegrations,
  validateNotionConnection,
  validateSlackConnection,
} from "../src/cli/integrations.js";
import { localFallbackConfig } from "../src/cli/config.js";

function slackResponse(body: unknown, scopes: string): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "x-oauth-scopes": scopes },
  });
}

test("Slack capability reporting maps granted scopes", () => {
  const capabilities = slackCapabilitiesFromScopes(["chat:write", "files:read"]);
  assert.equal(capabilities.messaging, true);
  assert.equal(capabilities.fileImport, true);
  assert.equal(capabilities.privateChannelProvisioning, false);
  assert.equal(capabilities.publicChannelProvisioning, false);
});

test("Slack validation reports granted scopes from auth.test", async () => {
  const fetchImpl = (async () =>
    slackResponse({ ok: true }, "chat:write, channels:manage")) as typeof fetch;
  const result = await validateSlackConnection("xoxb-secret", fetchImpl);
  assert.equal(result.ok, true);
  assert.deepEqual(result.capabilities?.scopes, ["chat:write", "channels:manage"]);
  assert.equal(result.capabilities?.publicChannelProvisioning, true);
  assert.equal(result.capabilities?.privateChannelProvisioning, false);
});

test("Slack validation fails when auth.test reports an error", async () => {
  const fetchImpl = (async () =>
    new Response(JSON.stringify({ ok: false, error: "invalid_auth" }), { status: 200 })) as typeof fetch;
  const result = await validateSlackConnection("bad-token", fetchImpl);
  assert.equal(result.ok, false);
  assert.match(result.message ?? "", /invalid_auth/);
});

test("Notion root page validation uses the configured page", async () => {
  let requestedUrl = "";
  const fetchImpl = (async (url: string | URL) => {
    requestedUrl = String(url);
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  const result = await validateNotionConnection("secret-token", "12345", fetchImpl);
  assert.equal(result.ok, true);
  assert.match(requestedUrl, /\/v1\/pages\/12345$/);
});

test("Notion validation reports an unauthorized token", async () => {
  const fetchImpl = (async () => new Response("{}", { status: 401 })) as typeof fetch;
  const result = await validateNotionConnection("bad-token", undefined, fetchImpl);
  assert.equal(result.ok, false);
  assert.match(result.message ?? "", /not authorized/);
});

test("Grafana validation checks the configured base URL", async () => {
  let requestedUrl = "";
  const fetchImpl = (async (url: string | URL) => {
    requestedUrl = String(url);
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  const result = await validateGrafanaConnection("https://grafana.example.com/", "token", fetchImpl);
  assert.equal(result.ok, true);
  assert.equal(requestedUrl, "https://grafana.example.com/api/user");
});

test("integration validation is skipped for disabled integrations", async () => {
  const config = localFallbackConfig("local", "owner@example.com");
  const notes = await validateIntegrations(config, {});
  assert.deepEqual(notes, []);
});
