/**
 * External PostgreSQL validation (docs/5.Setup.md section 4, "Database
 * selection"): connectivity, TLS, supported version, permissions and migration
 * privileges. Local mode is never a fallback for a failing external database.
 */
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import type { OuroConfig } from "../cli/config.js";

export const MIN_POSTGRES_MAJOR = 14;

export interface ExternalDatabaseResult {
  version: string;
  canCreate: boolean;
  backupCapability: {
    inRecovery: boolean;
    walLevel: string;
    backupCapable: boolean;
  };
}

/**
 * A provisional external-backup capability check: the server must be a
 * writable primary with WAL logging at least at the `replica` level. Full
 * backup/restore exercises remain a later increment.
 */
export function isExternalDatabaseBackupCapable(
  info: Pick<ExternalDatabaseResult["backupCapability"], "inRecovery" | "walLevel">,
): boolean {
  return !info.inRecovery && info.walLevel !== "minimal";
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
    const db: any = drizzle(client as unknown as pg.Client);
    const versionResult = await db.execute(sql`SELECT current_setting('server_version') AS version`);
    const version = versionResult.rows[0]?.version ?? "";
    const major = Number.parseInt(version.split(".")[0] ?? "", 10);
    if (!Number.isInteger(major) || major < MIN_POSTGRES_MAJOR) {
      throw new Error(
        `Unsupported PostgreSQL version ${version}; Ouro requires ${MIN_POSTGRES_MAJOR} or newer.`,
      );
    }
    // CREATE on the database is required for schema migrations.
    const privilegeResult = await db.execute(sql`SELECT has_database_privilege(current_user, current_database(), 'CREATE') AS allowed`);
    const canCreate = privilegeResult.rows[0]?.allowed === true;
    if (!canCreate) {
      throw new Error(
        `Database user ${config.user} lacks CREATE on ${config.name}; migration privileges are required.`,
      );
    }
    const backupResult = await db.execute(sql`SELECT pg_is_in_recovery() AS "inRecovery", current_setting('wal_level') AS "walLevel"`);
    const backupCapability = {
      inRecovery: backupResult.rows[0]?.inRecovery === true,
      walLevel: backupResult.rows[0]?.walLevel ?? "",
      backupCapable: false,
    };
    backupCapability.backupCapable = isExternalDatabaseBackupCapable(backupCapability);
    return { version, canCreate, backupCapability };
  } finally {
    await client.end().catch(() => undefined);
  }
}
