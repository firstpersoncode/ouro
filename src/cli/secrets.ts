/**
 * Secret generation and storage. Secrets never enter the Git working tree,
 * logs or diagnostic output (docs/5.Setup.md sections 4.3, 4.4 and 9).
 */
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

/** 32 random bytes, base64url encoded (43 chars, high entropy, URL/env safe). */
export function generateInternalSecret(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Write an env file with restrictive permissions. Idempotency rule
 * (docs/5.Setup.md section 4.8): re-running setup must not replace existing
 * secrets, so an existing file is left untouched.
 */
export async function writeSecretFile(
  secretsRoot: string,
  relativeName: string,
  values: Record<string, string>,
): Promise<{ path: string; created: boolean }> {
  const filePath = path.join(secretsRoot, relativeName);
  if (existsSync(filePath)) {
    await chmod(filePath, 0o600);
    return { path: filePath, created: false };
  }
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const body = `${Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n")}\n`;
  await writeFile(filePath, body, { mode: 0o600, flag: "wx" });
  return { path: filePath, created: true };
}

/** Read an existing secret env file without exposing values to logs. */
export async function readSecretEnv(filePath: string): Promise<Record<string, string>> {
  const raw = await readFile(filePath, "utf8");
  const values: Record<string, string> = {};
  for (const line of raw.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index > 0) values[line.slice(0, index)] = line.slice(index + 1);
  }
  return values;
}
