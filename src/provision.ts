/**
 * Provisioning operations shared by setup and future lifecycle/CI commands.
 * Uses only the repository's versioned Compose definitions
 * (docs/5.Setup.md sections 4.5, 5 and 6). No destructive operation here:
 * existing configuration, secrets and volumes are always preserved.
 */
import { mkdir, readFile, writeFile, chmod } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import YAML from "yaml";
import {
  configDir,
  configFilePath,
  dataDir,
  dashboardAddress,
  SECRET_FILES,
  type OuroConfig,
} from "./config.js";
import { generateInternalSecret, writeSecretFile } from "./secrets.js";

const exec = promisify(execFile);
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function infrastructurePath(...parts: string[]): string {
  return path.join(packageRoot, "infrastructure", ...parts);
}

export interface ProvisionResult {
  existingInstall: boolean;
  createdSecrets: string[];
  servicesStarted: string[];
  notes: string[];
  reportPath: string;
}

export async function loadExistingConfig(config: OuroConfig): Promise<OuroConfig | null> {
  const filePath = configFilePath(config);
  if (!existsSync(filePath)) return null;
  return YAML.parse(await readFile(filePath, "utf8")) as OuroConfig;
}

async function ensureDirectories(config: OuroConfig): Promise<void> {
  for (const dir of [
    config.deploymentRoot,
    configDir(config),
    path.join(configDir(config), "secrets"),
    path.join(configDir(config), "secrets", "integrations"),
    dataDir(config),
    path.join(dataDir(config), "postgres"),
    path.join(dataDir(config), config.hermes.dataDir),
    path.join(dataDir(config), "application"),
    path.join(dataDir(config), "attachments"),
  ]) {
    await mkdir(dir, { recursive: true });
  }
  await chmod(path.join(configDir(config), "secrets"), 0o700);
  await chmod(path.join(configDir(config), "secrets", "integrations"), 0o700);
  await chmod(configDir(config), 0o700);
}

async function writeConfigFiles(config: OuroConfig): Promise<void> {
  const filePath = configFilePath(config);
  if (!existsSync(filePath)) {
    await writeFile(filePath, YAML.stringify(config), { mode: 0o640, flag: "wx" });
  }
  // Hermes configuration is intentionally minimal until the runtime adapter
  // milestone defines its settings; data persistence exists from first setup.
  const hermesPath = path.join(configDir(config), "hermes.yaml");
  if (!existsSync(hermesPath)) {
    await writeFile(
      hermesPath,
      "# Hermes runtime configuration for this Ouro installation.\n" +
        "# Settings are added with the agent execution milestone (docs/6.RoadMap.md M4).\n",
      { mode: 0o640, flag: "wx" },
    );
  }
  const installationId = createHash("sha256")
    .update(path.resolve(config.deploymentRoot))
    .digest("hex")
    .slice(0, 12);
  const composeEnv = [
    `COMPOSE_PROJECT_NAME=ouro-${installationId}`,
    `OURO_CONFIG_DIR=${configDir(config)}`,
    `OURO_DATA_DIR=${dataDir(config)}`,
    `POSTGRES_IMAGE=${config.database.mode === "local" ? config.database.image : "postgres:16-alpine"}`,
  ].join("\n");
  const composeEnvPath = path.join(configDir(config), "compose.env");
  // Generated from desired configuration on every run; contains no secrets.
  await writeFile(composeEnvPath, `${composeEnv}\n`, { mode: 0o640 });
}

async function configureDatabaseSecrets(
  config: OuroConfig,
  databasePassword?: string,
): Promise<string[]> {
  const created: string[] = [];
  if (config.database.mode === "external" && !databasePassword) {
    const secretPath = path.join(configDir(config), "secrets", SECRET_FILES.database);
    if (!existsSync(secretPath)) {
      throw new Error(
        "External database password is required. Supply it interactively or set OURO_DB_PASSWORD in non-interactive mode.",
      );
    }
  }
  const values: Record<string, string> =
    config.database.mode === "local"
      ? {
          POSTGRES_DB: config.database.name,
          POSTGRES_USER: config.database.user,
          POSTGRES_PASSWORD: generateInternalSecret(),
        }
      : {
          PGHOST: config.database.host,
          PGPORT: String(config.database.port),
          PGDATABASE: config.database.name,
          PGUSER: config.database.user,
          PGPASSWORD: databasePassword ?? "",
        };
  const result = await writeSecretFile(
    path.join(configDir(config), "secrets"),
    SECRET_FILES.database,
    values,
  );
  if (result.created) created.push(SECRET_FILES.database);
  return created;
}

export async function configureIntegrationSecret(
  config: OuroConfig,
  name: "slack" | "notion" | "grafana" | "storage",
  values: Record<string, string>,
): Promise<void> {
  await writeSecretFile(path.join(configDir(config), "secrets"), SECRET_FILES[name], values);
}

export async function provisionOuro(
  config: OuroConfig,
  options: { databasePassword?: string; integrationSecrets?: Partial<Record<string, Record<string, string>>> } = {},
): Promise<ProvisionResult> {
  const existing = (await loadExistingConfig(config)) !== null;
  await ensureDirectories(config);
  const createdSecrets = await configureDatabaseSecrets(config, options.databasePassword);
  for (const [name, values] of Object.entries(options.integrationSecrets ?? {})) {
    if (values) {
      await configureIntegrationSecret(
        config,
        name as "slack" | "notion" | "grafana" | "storage",
        values,
      );
    }
  }
  await writeConfigFiles(config);
  const servicesStarted: string[] = [];
  const notes: string[] = [];

  if (config.database.mode === "local") {
    // Dependency order and readiness: this increment's only service is the
    // database; Compose --wait enforces its healthcheck.
    await exec(
      "docker",
      [
        "compose",
        "--file",
        infrastructurePath("compose", "docker-compose.yaml"),
        "--env-file",
        path.join(configDir(config), "compose.env"),
        "--profile",
        "local-db",
        "up",
        "--detach",
        "--wait",
      ],
      { timeout: 180_000 },
    );
    servicesStarted.push("postgres");
  } else {
    notes.push(
      "External PostgreSQL selected: no local database service provisioned; the external database remains canonical.",
    );
  }
  if (config.storage.mode === "local") {
    notes.push(
      `Attachments use quota-limited local storage (${config.storage.quotaMB} MB); offsite backups are not configured.`,
    );
  }
  if (config.dashboard.domain) {
    notes.push(
      "Public HTTPS routing requires Caddy and the Controller application, which are not part of this increment. Dashboard remains local-only. " +
        "No public port was opened.",
    );
  }
  notes.push(
    "Controller API, dashboard, Hermes runtime and integration adapters are not yet deployed; setup completed infrastructure preparation only.",
  );
  notes.push(`Dashboard will listen at ${dashboardAddress(config)} (local-only, never 0.0.0.0).`);
  notes.push(
    `Remote access without a domain: ssh -L ${config.dashboard.port}:127.0.0.1:${config.dashboard.port} <user>@<vps-host>`,
  );

  const report = {
    timestamp: new Date().toISOString(),
    environment: config.environment,
    databaseMode: config.database.mode,
    storageMode: config.storage.mode,
    dashboardAddress: dashboardAddress(config),
    integrations: Object.fromEntries(
      Object.entries(config.integrations).map(([key, value]) => [
        key,
        value.enabled ? "configured" : "skipped",
      ]),
    ),
    servicesStarted,
    notes,
  };
  const reportPath = path.join(configDir(config), "last-setup-report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o640 });
  return { existingInstall: existing, createdSecrets, servicesStarted, notes, reportPath };
}
