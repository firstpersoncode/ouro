/**
 * `ouro setup`: initial preparation of a fresh local or VPS environment.
 * This is a distinct operation from routine deployment (docs/5.Setup.md
 * sections 4 and 5). It is safe to retry; existing configuration and secrets
 * are reused rather than replaced.
 */
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import {
  configDir,
  configFilePath,
  localFallbackConfig,
  parseEnvironment,
  SECRET_FILES,
  validateConfig,
  type Environment,
  type OuroConfig,
} from "./config.js";
import { validateExternalDatabase } from "../store/database.js";
import { runPreflight } from "./preflight.js";
import { Prompter } from "./prompts.js";
import { provisionOuro } from "./provision.js";
import { validateIntegrations } from "./integrations.js";
import { readSecretEnv } from "./secrets.js";

export interface SetupOptions {
  environment?: Environment;
  config?: string;
  nonInteractive: boolean;
}

interface CollectedSecrets {
  databasePassword?: string;
  integrationSecrets: Record<string, Record<string, string>>;
}

function printPlan(config: OuroConfig): void {
  console.log("Planned Ouro setup:");
  console.log(`  Environment:       ${config.environment}`);
  console.log(`  Deployment root:   ${path.resolve(config.deploymentRoot)}`);
  console.log(`  Configuration:     ${configFilePath(config)}`);
  console.log(`  Database mode:     ${config.database.mode}`);
  console.log(`  Dashboard:         ${config.dashboard.domain ?? `127.0.0.1:${config.dashboard.port}`}`);
  console.log(`  Storage mode:      ${config.storage.mode}`);
  for (const [name, integration] of Object.entries(config.integrations)) {
    console.log(`  ${name.padEnd(16)} ${integration.enabled ? "connect" : "skipped"}`);
  }
}

async function collectInteractive(
  config: OuroConfig,
  prompter: Prompter,
  secrets: CollectedSecrets,
): Promise<void> {
  config.deploymentRoot = await prompter.ask("Deployment root", config.deploymentRoot);
  config.owner.email = await prompter.ask("Owner email", config.owner.email);
  const domain = await prompter.ask("Public dashboard domain (empty for local-only access)", "");
  config.dashboard.domain = domain || null;
  const portAnswer = await prompter.ask("Local dashboard port", String(config.dashboard.port));
  config.dashboard.port = Number.parseInt(portAnswer, 10);

  if (await prompter.confirm("Use an external PostgreSQL connection?", false)) {
    const host = await prompter.ask("PostgreSQL host");
    const port = Number.parseInt(await prompter.ask("PostgreSQL port", "5432"), 10);
    const name = await prompter.ask("PostgreSQL database name", "ouro");
    const user = await prompter.ask("PostgreSQL user", "ouro");
    const tls = await prompter.confirm("Require TLS for the database connection?", true);
    config.database = { mode: "external", host, port, name, user, tls };
    secrets.databasePassword = await prompter.secret("PostgreSQL password (hidden)");
    const result = await validateExternalDatabase(config.database, secrets.databasePassword);
    console.log(`External PostgreSQL validated: version ${result.version}, migration privileges OK.`);
  } else {
    config.database.name = await prompter.ask("Local database name", "ouro");
    config.database.user = await prompter.ask("Local database user", "ouro");
    // Local database credentials are generated internally, never prompted.
  }

  if (await prompter.confirm("Configure shared S3-compatible object storage?", false)) {
    const endpoint = await prompter.ask("S3 endpoint URL");
    const bucket = await prompter.ask("S3 bucket name");
    const region = await prompter.ask("S3 region", "auto");
    config.storage = { mode: "s3", endpoint, bucket, region };
    secrets.integrationSecrets.storage = {
      STORAGE_ACCESS_KEY_ID: await prompter.secret("S3 access key ID (hidden)"),
      STORAGE_SECRET_ACCESS_KEY: await prompter.secret("S3 secret access key (hidden)"),
    };
  }

  const slack = config.integrations.slack;
  slack.enabled = await prompter.confirm("Connect Slack now?", false);
  if (slack.enabled) {
    secrets.integrationSecrets.slack = {
      SLACK_BOT_TOKEN: await prompter.secret("Slack bot token (hidden)"),
      SLACK_APP_TOKEN: await prompter.secret("Slack app-level token for Socket Mode (hidden)"),
    };
    slack.publicAlertChannels = await prompter.confirm(
      "Create alert channels as public? (default is private)",
      false,
    );
    const channelMappingAnswer = await prompter.ask(
      "Slack channel IDs to map (comma-separated, optional)",
      "",
    );
    slack.channelMapping = channelMappingAnswer
      .split(",")
      .map((channel) => channel.trim())
      .filter(Boolean);
  }
  const notion = config.integrations.notion;
  notion.enabled = await prompter.confirm("Connect Notion now?", false);
  if (notion.enabled) {
    notion.rootPageId = await prompter.ask("Notion documentation root page ID (optional)", "");
    secrets.integrationSecrets.notion = {
      NOTION_TOKEN: await prompter.secret("Notion integration token (hidden)"),
    };
  }
  const grafana = config.integrations.grafana;
  grafana.enabled = await prompter.confirm("Connect client-managed Grafana now?", false);
  if (grafana.enabled) {
    grafana.url = await prompter.ask("Grafana base URL");
    secrets.integrationSecrets.grafana = {
      GRAFANA_SERVICE_ACCOUNT_TOKEN: await prompter.secret("Grafana scoped token (hidden)"),
    };
    grafana.alertCallback = await prompter.confirm(
      "Enable Grafana alert callback? (requires a separately reachable secured route)",
      false,
    );
  }

  if (await prompter.confirm("Configure backup retention now?", false)) {
    const retentionDays = Number.parseInt(
      await prompter.ask("Backup retention in days", "30"),
      10,
    );
    config.backup = { retentionDays };
  }
  config.hermes.dataDir = await prompter.ask("Hermes state directory", config.hermes.dataDir);
}

function requiredIntegrationSecrets(config: OuroConfig): string[] {
  const required: string[] = [];
  if (config.integrations.slack.enabled) required.push("slack");
  if (config.integrations.notion.enabled) required.push("notion");
  if (config.integrations.grafana.enabled) required.push("grafana");
  if (config.storage.mode === "s3") required.push("storage");
  return required;
}

async function loadIntegrationSecrets(
  config: OuroConfig,
  secrets: CollectedSecrets,
): Promise<void> {
  for (const name of requiredIntegrationSecrets(config)) {
    const filePath = path.join(
      configDir(config),
      "secrets",
      SECRET_FILES[name as "slack" | "notion" | "grafana" | "storage"],
    );
    if (!secrets.integrationSecrets[name]) {
      if (!existsSync(filePath)) {
        throw new Error(
          `Integration ${name} is enabled but its credentials were not collected and ${filePath} does not exist. ` +
            "Provide credentials interactively or create the protected secret file before non-interactive setup.",
        );
      }
      secrets.integrationSecrets[name] = await readSecretEnv(filePath);
    }
  }
}

export async function runSetup(options: SetupOptions): Promise<void> {
  const explicit = options.config
    ? validateConfig(YAML.parse(await readFile(options.config, "utf8")))
    : null;
  if (explicit && options.environment && options.environment !== explicit.environment) {
    throw new Error("--environment conflicts with the environment in --config.");
  }

  const prompter = options.nonInteractive ? null : new Prompter();
  try {
    // docs/5.Setup.md section 4.3 collects the environment interactively.
    let environment = options.environment ?? explicit?.environment;
    if (!environment && prompter) {
      environment = parseEnvironment(
        await prompter.ask("Environment (local or production)", "production"),
      );
    }
    environment ??= "production";

    // Retry/resume: an existing installation is reconciled with its existing
    // configuration; setup never regenerates secrets or resets persistent data.
    const probe = explicit ?? localFallbackConfig(environment, "");
    const existingPath = configFilePath(probe);
    const existingInstall = !options.config && existsSync(existingPath);

    let config: OuroConfig;
    const secrets: CollectedSecrets = { integrationSecrets: {} };
    if (explicit) {
      config = explicit;
    } else if (existingInstall) {
      config = validateConfig(YAML.parse(await readFile(existingPath, "utf8")));
      console.log(`Existing installation detected at ${config.deploymentRoot}; resuming without replacing configuration or secrets.`);
    } else {
      config = localFallbackConfig(environment, "owner@example.com");
      if (options.nonInteractive) {
        throw new Error("Non-interactive setup requires --config with a complete configuration file.");
      }
    }

    if (prompter && !existingInstall && !explicit) {
      await collectInteractive(config, prompter, secrets);
    }
    validateConfig(config);
    config.deploymentRoot = path.resolve(config.deploymentRoot);

    await loadIntegrationSecrets(config, secrets);
    for (const note of await validateIntegrations(config, secrets.integrationSecrets)) {
      console.log(note);
    }

    if (config.database.mode === "external" && !existingInstall) {
      secrets.databasePassword ??= process.env.OURO_DB_PASSWORD;
      if (!secrets.databasePassword) {
        const databaseSecretPath = path.join(configDir(config), "secrets", SECRET_FILES.database);
        if (existsSync(databaseSecretPath)) {
          secrets.databasePassword = (await readSecretEnv(databaseSecretPath)).POSTGRES_PASSWORD;
        }
      }
      if (!secrets.databasePassword) {
        throw new Error(
          "External database credentials are required: set OURO_DB_PASSWORD or pre-create config/secrets/database.env with POSTGRES_PASSWORD.",
        );
      }
      const result = await validateExternalDatabase(config.database, secrets.databasePassword);
      if (!result.backupCapability.backupCapable) {
        throw new Error(
          `External PostgreSQL backup capability could not be verified: server is ${result.backupCapability.inRecovery ? "in recovery" : `using WAL level ${result.backupCapability.walLevel}`}.`,
        );
      }
      console.log(`External PostgreSQL validated: version ${result.version}, migration privileges OK, backup capability OK.`);
    }

    // All preflight checks precede directory creation, secret writes or Docker.
    // An explicit --config may itself be the existing installation's config.
    const installationPresent = existingInstall || existsSync(configFilePath(config));
    const issues = await runPreflight(config, { existingInstall: installationPresent });
    for (const issue of issues) {
      console.error(`${issue.fatal ? "ERROR" : "NOTE"}: ${issue.message}`);
    }
    if (issues.some((issue) => issue.fatal)) {
      throw new Error("Preflight checks failed. No infrastructure changes were made.");
    }

    printPlan(config);
    if (prompter && !(await prompter.confirm("Proceed with provisioning?", false))) {
      throw new Error("Setup cancelled. No infrastructure changes were made.");
    }

    const result = await provisionOuro(config, secrets);
    console.log(`\nSetup completed${result.existingInstall ? " (resumed existing installation)" : ""}:`);
    console.log(`  Services started: ${result.servicesStarted.join(", ") || "none"}`);
    console.log(`  Secrets created:  ${result.createdSecrets.join(", ") || "existing secrets preserved"}`);
    for (const note of result.notes) console.log(`  - ${note}`);
    console.log(`Setup report: ${result.reportPath}`);
  } finally {
    prompter?.close();
  }
}
