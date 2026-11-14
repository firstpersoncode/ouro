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
import { runSetupMigrations } from "../app/provisioning.js";

const exec = promisify(execFile);
function resolvePackageRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const candidate of [
    path.resolve(here, "..", ".."),
    path.resolve(here, "..", "..", ".."),
  ]) {
    if (existsSync(path.join(candidate, "infrastructure", "compose", "docker-compose.yaml"))) {
      return candidate;
    }
  }
  return path.resolve(here, "..", "..", "..");
}
const packageRoot = resolvePackageRoot();

export function infrastructurePath(...parts: string[]): string {
  return path.join(packageRoot, "infrastructure", ...parts);
}

export interface ProvisionResult {
  existingInstall: boolean;
  createdSecrets: string[];
  servicesStarted: string[];
  appliedMigrations: string[];
  notes: string[];
  reportPath: string;
}

export interface ProvisionOptions {
  databasePassword?: string;
  integrationSecrets?: Partial<Record<string, Record<string, string>>>;
  /** Test seam for migration execution; real setup always runs migrations. */
  migrate?: (
    config: OuroConfig,
    options: { infrastructurePath: string; databasePassword?: string },
  ) => Promise<string[]>;
  /** Test seam for application service startup. */
  startApplication?: (config: OuroConfig) => Promise<string[]>;
  /** Test seam for readiness checks. */
  checkReady?: (config: OuroConfig) => Promise<void>;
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
    `DASHBOARD_DOMAIN=${config.dashboard.domain ?? ""}`,
    `DASHBOARD_PORT=${config.dashboard.port}`,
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
      ? (() => {
          const password = generateInternalSecret();
          return {
            POSTGRES_DB: config.database.name,
            POSTGRES_USER: config.database.user,
            POSTGRES_PASSWORD: password,
            DATABASE_URL: `postgres://${encodeURIComponent(config.database.user)}:${encodeURIComponent(password)}@postgres:5432/${encodeURIComponent(config.database.name)}?sslmode=disable`,
          };
        })()
      : (() => {
          const password = databasePassword ?? "";
          const sslmode = config.database.tls ? "require" : "disable";
          return {
            POSTGRES_HOST: config.database.host,
            POSTGRES_PORT: String(config.database.port),
            POSTGRES_DB: config.database.name,
            POSTGRES_USER: config.database.user,
            POSTGRES_PASSWORD: password,
            DATABASE_URL: `postgres://${encodeURIComponent(config.database.user)}:${encodeURIComponent(password)}@${config.database.host}:${config.database.port}/${encodeURIComponent(config.database.name)}?sslmode=${sslmode}`,
          };
        })();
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

async function startApplicationServices(config: OuroConfig): Promise<string[]> {
  const profiles = ["app"];
  if (config.dashboard.domain) profiles.push("public-https");
  await exec(
    "docker",
    [
      "compose",
      "--file",
      infrastructurePath("compose", "docker-compose.yaml"),
      "--env-file",
      path.join(configDir(config), "compose.env"),
      ...profiles.flatMap((profile) => ["--profile", profile]),
      "up",
      "--detach",
      "--wait",
    ],
    { timeout: 300_000 },
  );
  return ["app", "worker", ...(config.dashboard.domain ? ["caddy"] : [])];
}

async function waitForDashboardReady(config: OuroConfig): Promise<void> {
  const url = `http://127.0.0.1:${config.dashboard.port}/ready`;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // The service may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`Controller application readiness check failed at ${url}.`);
}

export async function provisionOuro(
  config: OuroConfig,
  options: ProvisionOptions = {},
): Promise<ProvisionResult> {
  const existing = (await loadExistingConfig(config)) !== null;
  await ensureDirectories(config);
  const createdSecrets = await configureDatabaseSecrets(config, options.databasePassword);
  const authSecretResult = await writeSecretFile(
    path.join(configDir(config), "secrets"),
    SECRET_FILES.auth,
    {
      OURO_OWNER_TOKEN: generateInternalSecret(),
      OURO_WORKER_TOKEN: generateInternalSecret(),
      OURO_INTEGRATION_TOKEN: generateInternalSecret(),
      OURO_BACKEND_TOKEN: generateInternalSecret(),
    },
  );
  if (authSecretResult.created) createdSecrets.push(SECRET_FILES.auth);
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
  const migrate = options.migrate ?? runSetupMigrations;
  const appliedMigrations = await migrate(config, {
    infrastructurePath: infrastructurePath("compose", "docker-compose.yaml"),
    databasePassword: options.databasePassword,
  });
  if (appliedMigrations.length > 0) {
    notes.push(`Applied migrations: ${appliedMigrations.join(", ")}.`);
  } else {
    notes.push("Application migrations are current.");
  }
  if (config.storage.mode === "local") {
    notes.push(
      `Attachments use quota-limited local storage (${config.storage.quotaMB} MB); offsite backups are not configured.`,
    );
  }
  const startApplication = options.startApplication ?? startApplicationServices;
  const applicationServices = await startApplication(config);
  servicesStarted.push(...applicationServices);
  const checkReady = options.checkReady ?? waitForDashboardReady;
  await checkReady(config);
  if (config.dashboard.domain) {
    notes.push(`Public HTTPS routing is configured for ${dashboardAddress(config)}.`);
  }
  notes.push(`Dashboard is available at ${dashboardAddress(config)} (never bound to 0.0.0.0).`);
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
    appliedMigrations,
    notes,
  };
  const reportPath = path.join(configDir(config), "last-setup-report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o640 });
  return { existingInstall: existing, createdSecrets, servicesStarted, appliedMigrations, notes, reportPath };
}
