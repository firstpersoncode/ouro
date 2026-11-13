/**
 * Preflight checks. Must complete before any infrastructure change and must
 * identify exact conflicts (docs/5.Setup.md section 4.2).
 */
import os from "node:os";
import net from "node:net";
import dns from "node:dns/promises";
import { execFile } from "node:child_process";
import { readFile, statfs } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { OuroConfig } from "./config.js";

const exec = promisify(execFile);

export interface PreflightIssue {
  fatal: boolean;
  message: string;
}

/** Provisional minima; exact sizing remains an implementation decision. */
export const MIN_MEMORY_MB = 2048;
export const MIN_DISK_MB = 10240;
export const MIN_DOCKER_VERSION = "20.10.0";
export const MIN_COMPOSE_VERSION = "2.20.0";
/** Provisional minimum: macOS 12 (Darwin kernel 21) or newer for local setup. */
export const MIN_MACOS_KERNEL_MAJOR = 21;

export interface OsVersionInfo {
  platform: NodeJS.Platform;
  version: string;
}

/** Read a concrete OS release string beyond `os.platform()`. */
export async function detectOsVersion(): Promise<OsVersionInfo> {
  const platform = os.platform();
  if (platform === "linux") {
    try {
      const raw = await readFile("/etc/os-release", "utf8");
      const entries = new Map(
        raw
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line && line.includes("="))
          .map((line) => {
            const index = line.indexOf("=");
            const key = line.slice(0, index);
            const value = line.slice(index + 1).replace(/^"|"$/g, "");
            return [key, value] as const;
          }),
      );
      const version = entries.get("VERSION_ID") ?? entries.get("PRETTY_NAME") ?? os.release();
      return { platform, version };
    } catch {
      return { platform, version: os.release() };
    }
  }
  return { platform, version: os.release() };
}

/**
 * Compare a semantic version string against a minimum (20.10.0, 2.20.0).
 * Non-numeric suffixes are ignored; missing segments are treated as 0.
 */
export function isVersionAtLeast(version: string | null, minimum: string): boolean {
  if (!version) return false;
  const parse = (value: string): number[] =>
    value
      .trim()
      .replace(/^v/, "")
      .split(".")
      .map((part) => Number.parseInt(part, 10) || 0)
      .slice(0, 3);
  const actual = parse(version);
  const required = parse(minimum);
  for (let index = 0; index < required.length; index += 1) {
    const delta = (actual[index] ?? 0) - (required[index] ?? 0);
    if (delta !== 0) return delta > 0;
  }
  return true;
}

export async function checkCommand(command: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await exec(command, args, { timeout: 15_000 });
    return stdout.trim();
  } catch {
    return null;
  }
}

export async function isPortFree(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen({ port, host }, () => {
      server.close(() => resolve(true));
    });
  });
}

/** Validate a concrete macOS Darwin kernel version, not just `os.platform()`. */
export function isMacosKernelSupported(version: string): boolean {
  const kernelMajor = Number.parseInt(version.split(".")[0] ?? "", 10);
  return Number.isInteger(kernelMajor) && kernelMajor >= MIN_MACOS_KERNEL_MAJOR;
}

export async function runPreflight(
  config: OuroConfig,
  options: { existingInstall?: boolean } = {},
): Promise<PreflightIssue[]> {
  const issues: PreflightIssue[] = [];
  const platform = os.platform();
  // Deferred decision (docs/5.Setup.md section 12): supported distro matrix.
  if (config.environment === "production" && platform !== "linux") {
    issues.push({
      fatal: true,
      message: `Production setup requires a supported Linux host; detected ${platform}.`,
    });
  } else if (platform !== "linux" && platform !== "darwin") {
    issues.push({ fatal: true, message: `Unsupported operating system: ${platform}.` });
  }
  if (os.arch() !== "x64" && os.arch() !== "arm64") {
    issues.push({ fatal: true, message: `Unsupported CPU architecture: ${os.arch()}.` });
  }
  const osVersion = await detectOsVersion();
  if (osVersion.platform === "darwin") {
    if (!isMacosKernelSupported(osVersion.version)) {
      issues.push({
        fatal: true,
        message: `Darwin kernel ${osVersion.version} is unsupported; Darwin kernel 21 (macOS 12) or newer is required.`,
      });
    }
  } else if (osVersion.platform === "linux") {
    issues.push({ fatal: false, message: `Linux distribution version: ${osVersion.version}.` });
  }
  const memoryMB = Math.floor(os.totalmem() / 1024 / 1024);
  if (memoryMB < MIN_MEMORY_MB) {
    issues.push({
      fatal: true,
      message: `Insufficient memory: ${memoryMB} MB available, ${MIN_MEMORY_MB} MB required.`,
    });
  }
  try {
    // The deployment root may not exist yet; stat the nearest existing parent
    // without creating anything during preflight.
    let probe = path.resolve(config.deploymentRoot);
    while (true) {
      try {
        const stats = await statfs(probe);
        const freeMB = Math.floor((Number(stats.bavail) * stats.bsize) / 1024 / 1024);
        if (freeMB < MIN_DISK_MB) {
          issues.push({
            fatal: true,
            message: `Insufficient disk space at ${config.deploymentRoot}: ${freeMB} MB free, ${MIN_DISK_MB} MB required.`,
          });
        }
        break;
      } catch {
        const parent = path.dirname(probe);
        if (parent === probe) throw new Error("no existing parent");
        probe = parent;
      }
    }
  } catch {
    issues.push({
      fatal: true,
      message: `Deployment root is not accessible: ${config.deploymentRoot}.`,
    });
  }
  const docker = await checkCommand("docker", ["version", "--format", "{{.Server.Version}}"]);
  if (!docker) {
    issues.push({
      fatal: true,
      message:
        "Docker Engine is unavailable. Install a supported Docker Engine and Docker Compose before running setup.",
    });
  }
  const compose = await checkCommand("docker", ["compose", "version", "--short"]);
  if (docker && !compose) {
    issues.push({ fatal: true, message: "Docker Compose plugin is unavailable." });
  }
  if (docker && !isVersionAtLeast(docker, MIN_DOCKER_VERSION)) {
    issues.push({
      fatal: true,
      message: `Docker Engine ${docker} is unsupported; ${MIN_DOCKER_VERSION} or newer is required.`,
    });
  }
  if (compose && !isVersionAtLeast(compose, MIN_COMPOSE_VERSION)) {
    issues.push({
      fatal: true,
      message: `Docker Compose ${compose} is unsupported; ${MIN_COMPOSE_VERSION} or newer is required.`,
    });
  }
  const git = await checkCommand("git", ["--version"]);
  if (!git) issues.push({ fatal: true, message: "Git is unavailable." });
  if (!options.existingInstall && !(await isPortFree(config.dashboard.port))) {
    issues.push({
      fatal: true,
      message: `Dashboard port ${config.dashboard.port} is already in use on 127.0.0.1. Choose another localhost port in the configuration; Ouro never binds the dashboard publicly.`,
    });
  }
  if (config.dashboard.domain) {
    try {
      await dns.resolve(config.dashboard.domain);
      issues.push({
        fatal: false,
        message: `DNS resolves for ${config.dashboard.domain}. Ensure inbound TCP 80 and 443 are reachable for Caddy certificate issuance.`,
      });
    } catch {
      issues.push({
        fatal: true,
        message: `DNS does not resolve for dashboard domain ${config.dashboard.domain}. Configure the DNS record before enabling public access.`,
      });
    }
  }
  return issues;
}
