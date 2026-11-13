/**
 * Connectivity and scope validation for optional integrations
 * (docs/5.Setup.md sections 4.7 and 4.8). Only an integration selected for
 * connection is required to pass these checks. Each result reports a
 * connected, unavailable or scope-limited capability without provisioning any
 * external service.
 */
import type { OuroConfig } from "./config.js";

type FetchLike = typeof fetch;

export interface SlackCapabilities {
  messaging: boolean;
  fileImport: boolean;
  /** Private channels require `groups:write`. */
  privateChannelProvisioning: boolean;
  /** Public channels require `channels:manage`. */
  publicChannelProvisioning: boolean;
  scopes: string[];
}

export interface SlackValidationResult {
  ok: boolean;
  capabilities?: SlackCapabilities;
  message?: string;
}

export interface NotionValidationResult {
  ok: boolean;
  message?: string;
}

export interface GrafanaValidationResult {
  ok: boolean;
  message?: string;
}

const requiredScopesFor = {
  messaging: ["chat:write"],
  fileImport: ["files:read"],
  privateChannelProvisioning: ["groups:write"],
  publicChannelProvisioning: ["channels:manage"],
} as const;

export function slackCapabilitiesFromScopes(scopes: string[]): SlackCapabilities {
  const granted = new Set(scopes);
  const any = (required: readonly string[]) => required.some((scope) => granted.has(scope));
  return {
    messaging: any(requiredScopesFor.messaging),
    fileImport: any(requiredScopesFor.fileImport),
    privateChannelProvisioning: any(requiredScopesFor.privateChannelProvisioning),
    publicChannelProvisioning: any(requiredScopesFor.publicChannelProvisioning),
    scopes,
  };
}

/**
 * Slack scopes arrive on the response headers; auth.test itself requires no
 * scopes, so one call is enough to read both identity and granted scopes.
 */
export async function validateSlackConnection(
  botToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<SlackValidationResult> {
  try {
    const response = await fetchImpl("https://slack.com/api/auth.test", {
      method: "POST",
      headers: { Authorization: `Bearer ${botToken}` },
    });
    if (!response.ok) {
      return { ok: false, message: `Slack auth.test returned HTTP ${response.status}.` };
    }
    const payload = (await response.json()) as { ok?: boolean; error?: string };
    if (payload.ok !== true) {
      return { ok: false, message: `Slack auth.test failed: ${payload.error ?? "unknown error"}.` };
    }
    const scopesHeader =
      response.headers.get("x-oauth-scopes") ??
      response.headers.get("X-OAuth-Scopes") ??
      "";
    const scopes = scopesHeader
      .split(",")
      .map((scope) => scope.trim())
      .filter(Boolean);
    return { ok: true, capabilities: slackCapabilitiesFromScopes(scopes) };
  } catch (error) {
    return {
      ok: false,
      message: `Slack auth.test is unreachable: ${error instanceof Error ? error.message : String(error)}.`,
    };
  }
}

export async function validateNotionConnection(
  token: string,
  rootPageId?: string,
  fetchImpl: FetchLike = fetch,
): Promise<NotionValidationResult> {
  const url = rootPageId
    ? `https://api.notion.com/v1/pages/${rootPageId}`
    : "https://api.notion.com/v1/users/me";
  try {
    const response = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": "2022-06-28",
      },
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: `Notion ${rootPageId ? "root page" : "integration token"} is not authorized (HTTP ${response.status}).` };
    }
    if (response.status === 404) {
      return { ok: false, message: `Notion root page ${rootPageId} was not found or is not accessible.` };
    }
    if (!response.ok) {
      return { ok: false, message: `Notion validation returned HTTP ${response.status}.` };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      message: `Notion is unreachable: ${error instanceof Error ? error.message : String(error)}.`,
    };
  }
}

function grafanaUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${path}`;
}

export async function validateGrafanaConnection(
  baseUrl: string,
  token: string,
  fetchImpl: FetchLike = fetch,
): Promise<GrafanaValidationResult> {
  try {
    const response = await fetchImpl(grafanaUrl(baseUrl, "/api/user"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: `Grafana service account token is not authorized (HTTP ${response.status}).` };
    }
    if (!response.ok) {
      return { ok: false, message: `Grafana validation returned HTTP ${response.status}.` };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      message: `Grafana is unreachable: ${error instanceof Error ? error.message : String(error)}.`,
    };
  }
}

/**
 * Validate every enabled integration that has credentials. Disabled
 * integrations are intentionally skipped and never fail core setup.
 */
export async function validateIntegrations(
  config: OuroConfig,
  secrets: Record<string, Record<string, string>>,
  fetchImpl: FetchLike = fetch,
): Promise<string[]> {
  const results: string[] = [];
  if (config.integrations.slack.enabled) {
    const token = secrets.slack?.SLACK_BOT_TOKEN;
    if (!token) {
      throw new Error("Slack is enabled but SLACK_BOT_TOKEN is missing.");
    }
    const result = await validateSlackConnection(token, fetchImpl);
    if (!result.ok) throw new Error(`Slack validation failed: ${result.message}`);
    if (result.capabilities) {
      const capabilities = result.capabilities;
      const channelCapability =
        capabilities.publicChannelProvisioning && capabilities.privateChannelProvisioning
          ? "public and private"
          : capabilities.publicChannelProvisioning
            ? "public"
            : capabilities.privateChannelProvisioning
              ? "private"
              : "none";
      results.push(
        `Slack connected. Messaging: ${capabilities.messaging ? "yes" : "no"}, file import: ${capabilities.fileImport ? "yes" : "no"}, channel provisioning: ${channelCapability}.`,
      );
      if (config.integrations.slack.publicAlertChannels && !capabilities.publicChannelProvisioning) {
        results.push(
          "Slack is configured to create public alert channels but lacks channels:write; alert channel creation will be unavailable.",
        );
      }
      if (!config.integrations.slack.publicAlertChannels && !capabilities.privateChannelProvisioning) {
        results.push(
          "Slack is configured to create private alert channels but lacks groups:write; alert channel creation will be unavailable.",
        );
      }
      if (capabilities.scopes.length) results.push(`Slack granted scopes: ${capabilities.scopes.join(", ")}.`);
    }
  }
  if (config.integrations.notion.enabled) {
    const token = secrets.notion?.NOTION_TOKEN;
    if (!token) {
      throw new Error("Notion is enabled but NOTION_TOKEN is missing.");
    }
    const result = await validateNotionConnection(token, config.integrations.notion.rootPageId, fetchImpl);
    if (!result.ok) throw new Error(`Notion validation failed: ${result.message}`);
    results.push("Notion connection validated.");
  }
  if (config.integrations.grafana.enabled) {
    const token = secrets.grafana?.GRAFANA_SERVICE_ACCOUNT_TOKEN;
    if (!token) {
      throw new Error("Grafana is enabled but GRAFANA_SERVICE_ACCOUNT_TOKEN is missing.");
    }
    const result = await validateGrafanaConnection(
      config.integrations.grafana.url ?? "",
      token,
      fetchImpl,
    );
    if (!result.ok) throw new Error(`Grafana validation failed: ${result.message}`);
    results.push("Grafana connection validated.");
  }
  return results;
}
