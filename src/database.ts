/**
 * External PostgreSQL validation (docs/5.Setup.md section 4, "Database
 * selection"): connectivity, TLS, supported version, permissions and migration
 * privileges. Local mode is never a fallback for a failing external database.
 */
import pg from "pg";
import type { OuroConfig } from "./config.js";

export const MIN_POSTGRES_MAJOR = 14;

export interface ExternalDatabaseResult {
  version: string;
  canCreate: boolean;
}

export async function validateExternalDatabase(
  config: Extract<OuroConfig["database"], { mode: "external" }>,
  password: string,
): Promise<ExternalDatabaseResult> {
  const client = new pg.Client({
    host: config.host,
    port: config.port,
    database: config.name,
    user: config.user,
    password,
    connectionTimeoutMillis: 10_000,
    // TLS must authenticate the provider. Self-signed deployments need a
    // trusted CA in the host trust store; silently accepting any certificate
    // would not satisfy the documented TLS validation requirement.
    ...(config.tls ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  try {
    await client.connect();
    const versionResult = await client.query<{ version: string }>(
      "SELECT current_setting('server_version') AS version",
    );
    const version = versionResult.rows[0]?.version ?? "";
    const major = Number.parseInt(version.split(".")[0] ?? "", 10);
    if (!Number.isInteger(major) || major < MIN_POSTGRES_MAJOR) {
      throw new Error(
        `Unsupported PostgreSQL version ${version}; Ouro requires ${MIN_POSTGRES_MAJOR} or newer.`,
      );
    }
    // CREATE on the database is required for schema migrations.
    const privilegeResult = await client.query<{ allowed: boolean }>(
      "SELECT has_database_privilege(current_user, current_database(), 'CREATE') AS allowed",
    );
    const canCreate = privilegeResult.rows[0]?.allowed === true;
    if (!canCreate) {
      throw new Error(
        `Database user ${config.user} lacks CREATE on ${config.name}; migration privileges are required.`,
      );
    }
    return { version, canCreate };
  } finally {
    await client.end().catch(() => undefined);
  }
}
