import { execFileSync } from "node:child_process";
import path from "node:path";
import pg from "pg";
import { applyMigrations } from "../store/migrations.js";
import { configDir, SECRET_FILES, type OuroConfig, dataDir } from "../cli/config.js";
import { existsSync, readFileSync } from "node:fs";
import crypto from "node:crypto";
import { readSecretEnv } from "../cli/secrets.js";

const ORIGINAL_ENV = { ...process.env };

function runDocker(args: string[], input?: string, env?: NodeJS.ProcessEnv): string {
  return execFileSync("docker", args, {
    encoding: "utf8",
    input,
    timeout: 180_000,
    env: env ?? process.env,
  });
}

function findLocalPostgresContainer(expectedDataDir: string): string | null {
  let ids: string[] = [];
  try {
    ids = runDocker(["ps", "-q", "--filter", "label=com.docker.compose.service=postgres"])
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  } catch {
    return null;
  }
  for (const id of ids) {
    try {
      const inspect = JSON.parse(runDocker(["inspect", id])) as Array<{
        Mounts?: Array<{ Source?: string; Destination?: string }>;
      }>;
      const mounts = inspect[0]?.Mounts ?? [];
      if (
        mounts.some(
          (mount) =>
            mount.Destination === "/var/lib/postgresql/data" &&
            (mount.Source === path.join(expectedDataDir, "postgres") ||
              (typeof mount.Source === "string" &&
                mount.Source.endsWith(`/${path.basename(expectedDataDir)}/postgres`))),
        )
      ) {
        return id;
      }
    } catch {
      // Ignore containers that cannot be inspected.
    }
  }
  return null;
}

export async function runSetupMigrations(
  config: OuroConfig,
  options: { infrastructurePath: string; databasePassword?: string },
): Promise<string[]> {
  if (config.database.mode === "external") {
    const secretPath = path.join(configDir(config), "secrets", SECRET_FILES.database);
    let secret: Record<string, string> = {};
    if (existsSync(secretPath)) {
      secret = await readSecretEnv(secretPath);
    } else if (!options.databasePassword) {
      throw new Error(`Missing database secret file: ${secretPath}`);
    }
    const password = options.databasePassword ?? secret.POSTGRES_PASSWORD;
    if (!password) {
      throw new Error("External database password is required.");
    }
    const client = new pg.Client({
      host: config.database.host,
      port: config.database.port,
      database: config.database.name,
      user: config.database.user,
      password,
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

  const expectedDataDir = dataDir(config);
  const dockerEnv = { ...ORIGINAL_ENV };
  delete dockerEnv.COMPOSE_PROJECT_NAME;
  dockerEnv.OURO_CONFIG_DIR = configDir(config);
  dockerEnv.OURO_DATA_DIR = expectedDataDir;

  // The disposable container may not be visible to `docker ps` immediately
  // after `up -d`. Wait for it before choosing the execution transport.
  let containerId: string | null = null;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    containerId = findLocalPostgresContainer(expectedDataDir);
    if (containerId) break;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }

  let projectName = "";
  try {
    const composeEnv = await (await import("node:fs/promises")).readFile(
      path.join(configDir(config), "compose.env"),
      "utf8",
    );
    const match = composeEnv.match(/^COMPOSE_PROJECT_NAME=(.+)$/m);
    if (match?.[1]) projectName = match[1].trim();
    else throw new Error("COMPOSE_PROJECT_NAME not found in compose.env");
  } catch {
    throw new Error(`Missing or invalid compose.env: ${path.join(configDir(config), "compose.env")}`);
  }

  const baseArgs = containerId
    ? ["exec", "-i", containerId, "psql", "-U", config.database.user, "-d", config.database.name, "-v", "ON_ERROR_STOP=1"]
    : [
        "compose",
        "--project-name",
        projectName,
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

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      if (containerId) {
        runDocker(["exec", containerId, "pg_isready", "-U", config.database.user, "-d", "postgres"], undefined, dockerEnv);
      } else {
        runDocker([
          "compose",
          "--project-name",
          projectName,
          "--file",
          options.infrastructurePath,
          "--env-file",
          path.join(configDir(config), "compose.env"),
          "exec",
          "-T",
          "postgres",
          "pg_isready",
          "-U",
          config.database.user,
          "-d",
          "postgres",
        ],
        undefined,
        dockerEnv,
      );
      }
      ready = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  if (!ready) {
    throw new Error(`Local PostgreSQL did not become ready before migration. containerId=${containerId}`);
  }

  const adminBase = containerId
    ? ["exec", "-i", containerId, "psql", "-U", config.database.user, "-d", "postgres", "-v", "ON_ERROR_STOP=1"]
    : [
        "compose",
        "--project-name",
        projectName,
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
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
      ];
  try {
    runDocker([...adminBase, "-c", `CREATE DATABASE "${config.database.name.replace(/"/g, '""')}"`], undefined, dockerEnv);
  } catch {
    // Database already exists or cannot be created by this user.
  }

  const migrationsFolder = path.resolve(
    path.dirname(new URL(import.meta.url).pathname),
    "../../drizzle",
  );
  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: Array<{ tag: string }>;
  };

  const applied: string[] = [];
  for (const entry of journal.entries) {
    const tag = entry.tag;
    const migrationFile = path.join(migrationsFolder, `${tag}.sql`);
    const migrationSqlRaw = readFileSync(migrationFile, "utf8");
    const migrationHash = crypto.createHash("sha256").update(migrationSqlRaw).digest("hex");

    let alreadyApplied = false;
    try {
      const existing = runDocker(
        [...baseArgs, "-tAc", `SELECT count(*) FROM drizzle.__drizzle_migrations WHERE hash = '${migrationHash}';`],
        undefined,
        dockerEnv,
      ).trim();
      alreadyApplied = existing !== "0";
    } catch {
      alreadyApplied = false;
    }
    if (alreadyApplied) continue;

    const statements = migrationSqlRaw
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean)
      .map((statement) =>
        statement
          .replace(/CREATE TABLE "/g, 'CREATE TABLE IF NOT EXISTS "')
          .replace(/CREATE INDEX "/g, 'CREATE INDEX IF NOT EXISTS "')
          .replace(/CREATE UNIQUE INDEX "/g, 'CREATE UNIQUE INDEX IF NOT EXISTS "'),
      );
    const migrationSql = [
      "BEGIN;",
      "CREATE SCHEMA IF NOT EXISTS drizzle;",
      "CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint);",
      ...statements,
      `INSERT INTO drizzle.__drizzle_migrations (hash, created_at) SELECT '${migrationHash}', ${Date.now()} WHERE NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE hash = '${migrationHash}');`,
      "COMMIT;",
    ].join("\n");
    runDocker([...baseArgs, "-f", "/dev/stdin"], migrationSql, dockerEnv);
    applied.push(tag);
  }
  return applied;
}