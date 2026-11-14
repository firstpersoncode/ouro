import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const COMPOSE_FILE = path.resolve(process.cwd(), "infrastructure/compose/docker-compose.yaml");

export function makeTempDirs(prefix: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const configDir = path.join(root, "config");
  const dataDir = path.join(root, "data");
  fs.mkdirSync(path.join(configDir, "secrets"), { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  return { root, configDir, dataDir };
}

export function writeLocalConfigEnv(configDir: string, dataDir: string) {
  const dbEnv = ["POSTGRES_USER=ouro", "POSTGRES_PASSWORD=secret", "POSTGRES_DB=ouro"].join("\n");
  fs.writeFileSync(path.join(configDir, "secrets", "database.env"), `${dbEnv}\n`);
  const composeEnv = [
    `OURO_CONFIG_DIR=${configDir}`,
    `OURO_DATA_DIR=${dataDir}`,
    "COMPOSE_PROJECT_NAME=ouro-test",
    "POSTGRES_IMAGE=postgres:16-alpine",
  ].join("\n");
  fs.writeFileSync(path.join(configDir, "compose.env"), `${composeEnv}\n`);
}

export function startLocalPostgres(projectName: string, configDir: string, _dataDir: string) {
  execFileSync(
    "docker",
    [
      "compose",
      "--project-name",
      projectName,
      "--file",
      COMPOSE_FILE,
      "--env-file",
      path.join(configDir, "compose.env"),
      "--profile",
      "local-db",
      "up",
      "-d",
      "postgres",
    ],
    { encoding: "utf8", stdio: "pipe", timeout: 180_000 },
  );
}

export function stopLocalPostgres(projectName: string, configDir: string) {
  try {
    execFileSync(
      "docker",
      [
        "compose",
        "--project-name",
        projectName,
        "--file",
        COMPOSE_FILE,
        "--env-file",
        path.join(configDir, "compose.env"),
        "--profile",
        "local-db",
        "down",
        "-v",
      ],
      { encoding: "utf8", stdio: "pipe", timeout: 180_000 },
    );
  } catch {
    // Best effort cleanup.
  }
}

export function dockerExecPsql(projectName: string, configDir: string, sql: string) {
  return execFileSync(
    "docker",
    [
      "compose",
      "--project-name",
      projectName,
      "--file",
      COMPOSE_FILE,
      "--env-file",
      path.join(configDir, "compose.env"),
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "ouro",
      "-d",
      "ouro",
      "-tAc",
      sql,
    ],
    { encoding: "utf8", timeout: 60_000 },
  );
}

export function startExternalPostgres(name: string) {
  try {
    execFileSync("docker", ["rm", "-f", name], { stdio: "pipe" });
  } catch {
    // Container may not exist.
  }
  execFileSync(
    "docker",
    [
      "run",
      "-d",
      "--name",
      name,
      "-e",
      "POSTGRES_USER=ouro",
      "-e",
      "POSTGRES_PASSWORD=secret",
      "-e",
      "POSTGRES_DB=ouro",
      "-p",
      "127.0.0.1::5432",
      "postgres:16-alpine",
    ],
    { encoding: "utf8", stdio: "pipe", timeout: 120_000 },
  );
  const portText = execFileSync("docker", ["port", name, "5432/tcp"], {
    encoding: "utf8",
  }).trim();
  const port = Number(portText.split(":").pop());
  if (!Number.isFinite(port)) {
    throw new Error(`Could not determine published port for ${name}: ${portText}`);
  }
  return {
    name,
    port,
    connectionString: `postgresql://ouro:secret@127.0.0.1:${port}/ouro`,
  };
}

export function stopExternalPostgres(name: string) {
  try {
    execFileSync("docker", ["rm", "-f", name], { stdio: "pipe" });
  } catch {
    // Best effort cleanup.
  }
}

export async function waitForPostgres(connectionString: string, attempts = 60) {
  const pg = await import("pg");
  for (let i = 0; i < attempts; i++) {
    const client = new pg.default.Client({ connectionString, connectionTimeoutMillis: 2_000 });
    try {
      await client.connect();
      await client.query("SELECT 1");
      await client.end();
      return;
    } catch {
      await client.end().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  throw new Error(`PostgreSQL did not become ready: ${connectionString}`);
}