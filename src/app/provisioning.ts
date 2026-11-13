import { execFileSync } from "node:child_process";
import path from "node:path";
import pg from "pg";
import { MIGRATIONS, applyMigrations } from "./migrations.js";
import { configDir, SECRET_FILES, type OuroConfig } from "../config.js";
import { readSecretEnv } from "../secrets.js";

function runDocker(args: string[], input?: string): string {
  return execFileSync("docker", args, {
    encoding: "utf8",
    input,
    timeout: 180_000,
  });
}

/**
 * Apply initial application migrations after the database is reachable.
 * Local PostgreSQL stays private: migrations run through the Compose
 * container instead of publishing a database port on the host.
 */
export async function runSetupMigrations(
  config: OuroConfig,
  options: { infrastructurePath: string; databasePassword?: string },
): Promise<string[]> {
  if (config.database.mode === "external") {
    const secretPath = path.join(configDir(config), "secrets", SECRET_FILES.database);
    const secret = await readSecretEnv(secretPath);
    const client = new pg.Client({
      host: config.database.host,
      port: config.database.port,
      database: config.database.name,
      user: config.database.user,
      password: options.databasePassword ?? secret.PGPASSWORD ?? process.env.OURO_DB_PASSWORD,
      connectionTimeoutMillis: 10_000,
      ...(config.database.tls ? { ssl: { rejectUnauthorized: true } } : {}),
    });
    await client.connect();
    try {
      return await applyMigrations({ client });
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  const args = [
    "compose",
    "--file",
    options.infrastructurePath,
    "--env-file",
    path.join(configDir(config), "compose.env"),
    "exec",
    "-T",
    "postgres",
    "psql",
    "-U",
    config.database.user,
    "-d",
    config.database.name,
    "-v",
    "ON_ERROR_STOP=1",
  ];
  runDocker([...args, "-c", "CREATE TABLE IF NOT EXISTS migration_history (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());"]);
  const applied: string[] = [];
  for (const migration of MIGRATIONS) {
    const id = migration.id.replace(/'/g, "''");
    const existing = runDocker([...args, "-tAc", `SELECT id FROM migration_history WHERE id = '${id}';`]);
    if (existing.trim()) continue;
    runDocker([...args, "-f", "/dev/stdin"], `BEGIN; ${migration.sql}\nINSERT INTO migration_history (id) VALUES ('${id}'); COMMIT;`);
    applied.push(migration.id);
  }
  return applied;
}
