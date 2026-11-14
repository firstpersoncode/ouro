import { execFileSync } from "node:child_process";
import path from "node:path";
import pg from "pg";

export interface LocalPostgresFixture {
  projectName: string;
  composeFile: string;
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  connectionString: string;
  stop(options?: { removeVolumes?: boolean }): Promise<void>;
}

export interface StartLocalPostgresOptions {
  projectName?: string;
  image?: string;
  user?: string;
  password?: string;
  database?: string;
  timeoutMs?: number;
}

const DEFAULT_COMPOSE_FILE = path.resolve(
  process.cwd(),
  "infrastructure",
  "compose",
  "docker-compose.test.yaml",
);

function runDocker(args: string[], env?: NodeJS.ProcessEnv): string {
  return execFileSync("docker", args, {
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 180_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function parsePort(output: string): number {
  const match = output.trim().match(/:(\d+)\s*$/);
  if (!match) throw new Error(`Could not parse published PostgreSQL port from: ${output.trim()}`);
  return Number(match[1]);
}

export async function startLocalPostgres(
  options: StartLocalPostgresOptions = {},
): Promise<LocalPostgresFixture> {
  const projectName =
    options.projectName ?? `ouro-test-${process.pid}-${Date.now()}`;
  const user = options.user ?? "ouro_test";
  const password = options.password ?? "ouro_test_password";
  const database = options.database ?? "ouro_test";
  const image = options.image ?? "postgres:16-alpine";
  const composeFile = DEFAULT_COMPOSE_FILE;
  const env = {
    COMPOSE_PROJECT_NAME: projectName,
    POSTGRES_IMAGE: image,
    POSTGRES_USER: user,
    POSTGRES_PASSWORD: password,
    POSTGRES_DB: database,
  } as unknown as NodeJS.ProcessEnv;

  runDocker(
    ["compose", "-p", projectName, "-f", composeFile, "up", "-d", "--wait"],
    env,
  );

  const portOutput = runDocker(
    ["compose", "-p", projectName, "-f", composeFile, "port", "postgres", "5432"],
    env,
  );
  const port = parsePort(portOutput);
  const host = "127.0.0.1";
  const connectionString = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;

  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5_000 });
  const deadline = Date.now() + (options.timeoutMs ?? 30_000);
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      await client.connect();
      await client.query("SELECT 1");
      await client.end();
      lastError = undefined;
      break;
    } catch (error) {
      lastError = error;
      await client.end().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  if (lastError) throw lastError instanceof Error ? lastError : new Error(String(lastError));

  const stop = async (options: { removeVolumes?: boolean } = {}): Promise<void> => {
    const removeVolumes = options.removeVolumes ?? true;
    const args = ["compose", "-p", projectName, "-f", composeFile, "down", "--remove-orphans", "--timeout", "30"];
    if (removeVolumes) args.splice(args.length - 2, 0, "-v");
    try {
      runDocker(args, env);
    } catch {
      // Best-effort cleanup.
    }
  };

  return {
    projectName,
    composeFile,
    host,
    port,
    user,
    password,
    database,
    connectionString,
    stop,
  };
}

export const startPostgres = startLocalPostgres;
export const createLocalPostgres = startLocalPostgres;
export const createPostgresFixture = startLocalPostgres;
