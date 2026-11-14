/**
 * Configuration model for one Ouro installation.
 * Traceability: docs/5.Setup.md sections 3 (configuration model), 4.1 (setup
 * modes), 4.3 (interactive configuration), 4.6 (dashboard access).
 * Non-secret values live here; credentials live in the secrets mechanism only.
 */

export type Environment = "local" | "production";

/** Parse an interactive environment answer (docs/5.Setup.md section 4.3). */
export function parseEnvironment(answer: string): Environment {
  const value = answer.trim().toLowerCase();
  if (value !== "local" && value !== "production") {
    throw new Error("Environment must be local or production.");
  }
  return value;
}

export type DatabaseConfig =
  | {
      mode: "local";
      name: string;
      user: string;
      /** PostgreSQL image, version enabled per docs/5.Setup.md section 3. */
      image: string;
    }
  | {
      mode: "external";
      name: string;
      host: string;
      port: number;
      user: string;
      /** Whether TLS is required when connecting to the external server. */
      tls: boolean;
    };

export type StorageConfig =
  | { mode: "local"; quotaMB: number }
  | {
      mode: "s3";
      endpoint: string;
      region: string;
      bucket: string;
    };

export interface SlackConfig {
  enabled: boolean;
  /** Socket Mode is the default per docs/5.Setup.md section 4.3. */
  socketMode: boolean;
  /** Private alert channels are the default; public requires explicit choice. */
  publicAlertChannels: boolean;
  /** Explicitly mapped Slack channel IDs; names are not stable identifiers. */
  channelMapping?: string[];
}

export interface NotionConfig {
  enabled: boolean;
  /** Selected documentation root page supplied by the operator. */
  rootPageId?: string;
}

export interface GrafanaConfig {
  enabled: boolean;
  url?: string;
  /** Alert delivery requires a separately configured reachable callback. */
  alertCallback: boolean;
}

export interface OuroConfig {
  version: 1;
  environment: Environment;
  /** Deployment root; config and data live outside the Git working tree. */
  deploymentRoot: string;
  owner: { email: string };
  dashboard: {
    /** Null means local-only access at 127.0.0.1:<port>. */
    domain: string | null;
    port: number;
  };
  database: DatabaseConfig;
  storage: StorageConfig;
  integrations: {
    slack: SlackConfig;
    notion: NotionConfig;
    grafana: GrafanaConfig;
  };
  backup?: {
    /** Retention window in days for Ouro-managed backups. */
    retentionDays?: number;
  };
  hermes: {
    /** Persistent Hermes state directory name under the deployment data root. */
    dataDir: string;
  };
}

export const DASHBOARD_DEFAULT_PORT = 26925;
export const POSTGRES_DEFAULT_IMAGE = "postgres:16-alpine";

export function localFallbackConfig(environment: Environment, ownerEmail: string): OuroConfig {
  return {
    version: 1,
    environment,
    deploymentRoot: environment === "production" ? "/opt/ouro" : ".ouro-local",
    owner: { email: ownerEmail },
    dashboard: { domain: null, port: DASHBOARD_DEFAULT_PORT },
    database: {
      mode: "local",
      name: "ouro",
      user: "ouro",
      image: POSTGRES_DEFAULT_IMAGE,
    },
    storage: { mode: "local", quotaMB: 10240 },
    integrations: {
      slack: { enabled: false, socketMode: true, publicAlertChannels: false },
      notion: { enabled: false },
      grafana: { enabled: false, alertCallback: false },
    },
    hermes: { dataDir: "hermes" },
  };
}

export function configDir(config: OuroConfig): string {
  return `${config.deploymentRoot}/config`;
}

export function dataDir(config: OuroConfig): string {
  return `${config.deploymentRoot}/data`;
}

export function configFilePath(config: OuroConfig): string {
  return `${configDir(config)}/${config.environment}.yaml`;
}

export function dashboardAddress(config: OuroConfig): string {
  return config.dashboard.domain
    ? `https://${config.dashboard.domain}`
    : `http://127.0.0.1:${config.dashboard.port}`;
}

/** Secret file names under config/secrets, per docs/5.Setup.md section 4.4. */
export const SECRET_FILES = {
  database: "database.env",
  slack: "integrations/slack.env",
  notion: "integrations/notion.env",
  grafana: "integrations/grafana.env",
  storage: "integrations/storage.env",
  auth: "auth.env",
} as const;

/** Validation: fails setup before any machine change (section 4.2). */
export function validateConfig(raw: unknown): OuroConfig {
  const errors: string[] = [];
  const fail = (message: string) => errors.push(message);
  const c = raw as Partial<OuroConfig> | null;
  if (!c || typeof c !== "object") throw new Error("Configuration must be a mapping.");
  if (c.version !== 1) fail("version must be 1");
  if (c.environment !== "local" && c.environment !== "production") {
    fail("environment must be local or production");
  }
  if (!c.deploymentRoot || typeof c.deploymentRoot !== "string") {
    fail("deploymentRoot is required");
  }
  if (!c.owner || typeof c.owner.email !== "string" || !c.owner.email.includes("@")) {
    fail("owner.email must be a valid email address");
  }
  if (!c.dashboard || typeof c.dashboard !== "object") {
    fail("dashboard is required");
  } else {
    const { domain, port } = c.dashboard;
    if (domain !== null && (typeof domain !== "string" || !domain.trim())) {
      fail("dashboard.domain must be null or a non-empty hostname");
    }
    if (!Number.isInteger(port) || (port as number) < 1024 || (port as number) > 65535) {
      fail("dashboard.port must be an integer between 1024 and 65535");
    }
  }
  const db = c.database as DatabaseConfig | undefined;
  if (!db) {
    fail("database is required");
  } else if (db.mode === "local") {
    if (!db.name) fail("database.name is required");
    if (!db.user) fail("database.user is required");
    if (!db.image) fail("database.image is required for local mode");
  } else if (db.mode === "external") {
    if (!db.host) fail("database.host is required for external mode");
    if (!db.name) fail("database.name is required for external mode");
    if (!db.user) fail("database.user is required for external mode");
    if (!Number.isInteger(db.port)) fail("database.port must be an integer");
  } else {
    fail("database.mode must be local or external");
  }
  const storage = c.storage as StorageConfig | undefined;
  if (!storage) {
    fail("storage is required");
  } else if (storage.mode === "local") {
    if (!Number.isInteger(storage.quotaMB) || storage.quotaMB <= 0) {
      fail("storage.quotaMB must be a positive integer");
    }
  } else if (storage.mode === "s3") {
    if (!storage.endpoint) fail("storage.endpoint is required for s3 mode");
    if (!storage.bucket) fail("storage.bucket is required for s3 mode");
  } else {
    fail("storage.mode must be local or s3");
  }
  if (!c.integrations) {
    fail("integrations is required (disabled integrations are valid)");
  } else {
    if (!c.integrations.slack) fail("integrations.slack is required (enabled: false to skip)");
    if (!c.integrations.notion) fail("integrations.notion is required (enabled: false to skip)");
    if (!c.integrations.grafana) fail("integrations.grafana is required (enabled: false to skip)");
  }
  if (!c.hermes?.dataDir || typeof c.hermes.dataDir !== "string") {
    fail("hermes.dataDir is required");
  }
  if (c.backup) {
    if (typeof c.backup !== "object" || c.backup === null) {
      fail("backup must be a mapping");
    } else if (c.backup.retentionDays !== undefined) {
      if (!Number.isInteger(c.backup.retentionDays) || (c.backup.retentionDays as number) <= 0) {
        fail("backup.retentionDays must be a positive integer");
      }
    }
  }
  if (c.integrations?.slack?.channelMapping) {
    const mapping = c.integrations.slack.channelMapping;
    if (!Array.isArray(mapping) || mapping.some((channel) => typeof channel !== "string" || !channel.trim())) {
      fail("integrations.slack.channelMapping must be an array of non-empty channel IDs");
    }
  }
  const grafana = c.integrations?.grafana;
  if (grafana?.enabled && !grafana.url) {
    fail("integrations.grafana.url is required when grafana is enabled");
  }
  if (grafana?.alertCallback && !grafana.enabled) {
    fail("integrations.grafana.alertCallback requires grafana to be enabled");
  }
  if (errors.length > 0) {
    throw new Error(`Invalid configuration:\n- ${errors.join("\n- ")}`);
  }
  return raw as OuroConfig;
}
