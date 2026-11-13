import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { createMemoryDashboardStore, createPgDashboardStore, type DashboardStore } from "./dashboardStore.js";
import { internalError, methodNotAllowed, notFound, sendError, sendJson } from "./http.js";
import { createLogger, type Logger } from "./logging.js";
import { createAuthenticator } from "./auth.js";
import type { Authenticator } from "./auth.js";
import { createMemorySessionStore, createPgSessionStore, type SessionStore } from "./sessions.js";

export interface ApiOptions {
  /** Port to bind. Defaults to 3000 for local development. */
  port?: number;
  host?: string;
  logger?: Logger;
  /** Optional bearer-token authenticator for protected routes. */
  authenticator?: Authenticator;
  /** Optional owner session store. */
  sessionStore?: SessionStore;
  /** Optional dashboard data source. */
  dashboardStore?: DashboardStore;
  /** Directory containing the built React dashboard. */
  dashboardDir?: string;
  /** Allowed CORS origin(s) for browser access to the API. */
  allowedOrigin?: string;
  allowedOrigins?: string | string[];
  corsOrigin?: string;
  corsOrigins?: string | string[];
  dashboardOrigin?: string;
  /** CSRF token required on proxied API requests. */
  csrfToken?: string;
  csrfSecret?: string;
  csrf?: string;
  /** Optional database connection string for the API process. */
  databaseUrl?: string;
}


function normalizeOrigins(value: string | string[] | undefined): string[] {
  if (!value) return [];
  const values = Array.isArray(value) ? value : String(value).split(",");
  return values.map((item) => item.trim()).filter(Boolean);
}

export function createApiServer(options: ApiOptions = {}): http.Server {
  const logger = options.logger ?? createLogger("api");
  const dashboardStore = options.dashboardStore ?? createMemoryDashboardStore();
  const dashboardDir = options.dashboardDir ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dashboard");

  const allowedOrigins = normalizeOrigins(
    options.allowedOrigins ??
      options.allowedOrigin ??
      options.corsOrigins ??
      options.corsOrigin ??
      options.dashboardOrigin ??
      process.env.OURO_DASHBOARD_ORIGIN ??
      process.env.DASHBOARD_ORIGIN ??
      process.env.CORS_ORIGIN,
  );
  const csrfToken =
    options.csrfToken ??
    options.csrfSecret ??
    options.csrf ??
    process.env.OURO_CSRF_TOKEN ??
    process.env.CSRF_TOKEN ??
    "";

  async function serveDashboard(res: http.ServerResponse, requestPath: string): Promise<void> {
    const relativePath = requestPath === "/" ? "index.html" : path.normalize(requestPath).replace(/^[/\\]+/, "");
    const resolvedPath = path.resolve(dashboardDir, relativePath);
    if (!resolvedPath.startsWith(dashboardDir + path.sep)) {
      notFound(res, "GET", requestPath);
      return;
    }
    try {
      const stat = await fs.stat(resolvedPath);
      if (!stat.isFile()) throw new Error("not a file");
      const body = await fs.readFile(resolvedPath);
      res.statusCode = 200;
      res.setHeader("Content-Type", contentTypeFor(resolvedPath));
      res.end(body);
    } catch {
      try {
        const index = await fs.readFile(path.join(dashboardDir, "index.html"));
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(index);
      } catch {
        notFound(res, "GET", requestPath);
      }
    }
  }

  const authenticator = options.authenticator;
  const sessionStore = options.sessionStore ?? createMemorySessionStore();

  function parseCookies(header: string | undefined): Record<string, string> {
    const result: Record<string, string> = {};
    if (!header) return result;
    for (const part of header.split(";")) {
      const index = part.indexOf("=");
      if (index > 0) {
        const key = part.slice(0, index).trim();
        const value = part.slice(index + 1).trim();
        result[key] = decodeURIComponent(value);
      }
    }
    return result;
  }

  async function readJsonBody(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<Record<string, unknown> | null> {
    const chunks: Buffer[] = [];
    let size = 0;
    const MAX = 64 * 1024;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > MAX) {
        sendError(res, 413, "request_too_large", "Request body is too large.");
        return null;
      }
      chunks.push(buffer);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    if (!raw.trim()) return {};
    const contentType = String(req.headers["content-type"] ?? "");
    if (!contentType.toLowerCase().startsWith("application/json")) {
      sendError(res, 415, "invalid_content_type", "Content-Type must be application/json.");
      return null;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        sendError(res, 400, "invalid_json", "Request body must be a JSON object.");
        return null;
      }
      return parsed as Record<string, unknown>;
    } catch {
      sendError(res, 400, "invalid_json", "Request body is not valid JSON.");
      return null;
    }
  }

  async function actorFromRequest(req: http.IncomingMessage): Promise<import("./auth.js").Actor | null> {
    if (authenticator) {
      const actor = authenticator.authenticate({ authorization: req.headers.authorization });
      if (actor) return actor;
    }
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies.ouro_session;
    if (token) {
      const actor = await sessionStore.validateSession(token);
      if (actor) return actor;
    }
    return null;
  }

  function isSecureRequest(req: http.IncomingMessage): boolean {
    if (req.headers["x-forwarded-proto"] === "https") return true;
    return Boolean((req.socket as { encrypted?: boolean }).encrypted);
  }

  function setSessionCookie(res: http.ServerResponse, token: string, req: http.IncomingMessage): void {
    const parts = [
      `ouro_session=${encodeURIComponent(token)}`,
      "HttpOnly",
      "Path=/",
      "SameSite=Lax",
      `Max-Age=${8 * 60 * 60}`,
    ];
    if (isSecureRequest(req)) parts.push("Secure");
    res.setHeader("Set-Cookie", parts.join("; "));
  }

  function clearSessionCookie(res: http.ServerResponse, req: http.IncomingMessage): void {
    const parts = ["ouro_session=", "HttpOnly", "Path=/", "SameSite=Lax", "Max-Age=0"];
    if (isSecureRequest(req)) parts.push("Secure");
    res.setHeader("Set-Cookie", parts.join("; "));
  }

  function isAuthPath(path: string): boolean {
    return (
      path === "/api/auth/login" ||
      path === "/api/login" ||
      path === "/login" ||
      path === "/api/auth/logout" ||
      path === "/api/logout" ||
      path === "/logout" ||
      path === "/api/auth/session" ||
      path === "/api/session"
    );
  }

  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const requestPath = url.pathname;
    const requestId = randomUUID();
    res.setHeader("X-Request-Id", requestId);

    void (async () => {
      try {
        const method = req.method ?? "GET";
        const actor = await actorFromRequest(req).catch(() => null);
        logger.info("request", {
          requestId,
          method,
          path: requestPath,
          actorId: actor?.id ?? null,
          actorRole: actor?.role ?? null,
        });

        const origin = req.headers.origin;
        if (origin) {
          if (req.method === "OPTIONS") {
            if (allowedOrigins.includes(origin)) {
              res.statusCode = 204;
              res.setHeader("Access-Control-Allow-Origin", origin);
              res.setHeader("Vary", "Origin");
              res.setHeader("Access-Control-Allow-Credentials", "true");
              res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
              res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-CSRF-Token");
              res.setHeader("Access-Control-Max-Age", "600");
              res.end();
              return;
            }
            sendError(res, 403, "cors_origin_not_allowed", "Origin is not allowed.");
            return;
          }
          if (!allowedOrigins.includes(origin)) {
            sendError(res, 403, "cors_origin_not_allowed", "Origin is not allowed.");
            return;
          }
          res.setHeader("Access-Control-Allow-Origin", origin);
          res.setHeader("Vary", "Origin");
          res.setHeader("Access-Control-Allow-Credentials", "true");
        }

        if (csrfToken && (requestPath === "/me" || requestPath.startsWith("/api/"))) {
          const supplied = req.headers["x-csrf-token"];
          if (supplied !== csrfToken) {
            sendError(res, 403, "csrf_token_invalid", "CSRF token is missing or invalid.");
            return;
          }
        }

        if (method !== "GET" && method !== "POST") {
          methodNotAllowed(res);
          return;
        }

        if (requestPath === "/health") {
          sendJson(res, 200, { status: "ok" });
          return;
        }
        if (requestPath === "/ready") {
          try {
            const status = await dashboardStore.status();
            sendJson(res, 200, { status: status.database === "ready" ? "ready" : "not-ready", checks: { database: status.database } });
          } catch {
            sendJson(res, 200, { status: "not-ready", checks: { database: "not-ready" } });
          }
          return;
        }

        // Auth routes
        if (requestPath === "/api/auth/login" || requestPath === "/api/login" || requestPath === "/login") {
          if (method !== "POST") {
            methodNotAllowed(res);
            return;
          }
          if (!authenticator) {
            sendError(res, 503, "authenticator_not_configured", "Authentication is not configured.");
            return;
          }
          const body = await readJsonBody(req, res);
          if (body === null) return;
          const tokenCandidate =
            (typeof body.token === "string" && body.token) ||
            (typeof body.password === "string" && body.password) ||
            (typeof body.ownerToken === "string" && body.ownerToken) ||
            null;
          const authorization =
            typeof body.authorization === "string" ? body.authorization : tokenCandidate ? `Bearer ${tokenCandidate}` : req.headers.authorization;
          const actor = authenticator.authenticate({ authorization });
          if (!actor || actor.role !== "owner") {
            sendError(res, 401, "unauthorized", "Authentication required.");
            return;
          }
          const sessionToken = await sessionStore.createSession(actor);
          setSessionCookie(res, sessionToken, req);
          sendJson(res, 200, actor);
          return;
        }

        if (requestPath === "/api/auth/logout" || requestPath === "/api/logout" || requestPath === "/logout") {
          if (method !== "POST") {
            methodNotAllowed(res);
            return;
          }
          const cookies = parseCookies(req.headers.cookie);
          if (cookies.ouro_session) await sessionStore.revokeSession(cookies.ouro_session);
          clearSessionCookie(res, req);
          res.statusCode = 204;
          res.end();
          return;
        }

        if (requestPath === "/api/auth/session" || requestPath === "/api/session") {
          if (method !== "GET") {
            methodNotAllowed(res);
            return;
          }
          const actor = await actorFromRequest(req);
          if (!actor) {
            sendError(res, 401, "unauthorized", "Authentication required.");
            return;
          }
          sendJson(res, 200, actor);
          return;
        }

        // Protected canonical reads require an owner.
        const protectedOwnerPaths = new Set(["/api/status", "/api/documents", "/api/conversations"]);
        if (protectedOwnerPaths.has(requestPath)) {
          const actor = await actorFromRequest(req);
          if (!actor) {
            sendError(res, 401, "unauthorized", "Authentication required.");
            return;
          }
          if (actor.role !== "owner") {
            sendError(res, 403, "forbidden", "Insufficient role.");
            return;
          }
          if (requestPath === "/api/status") {
            sendJson(res, 200, await dashboardStore.status());
            return;
          }
          if (requestPath === "/api/documents") {
            sendJson(res, 200, await dashboardStore.listDocuments());
            return;
          }
          if (requestPath === "/api/conversations") {
            sendJson(res, 200, await dashboardStore.listConversations());
            return;
          }
        }

        if (requestPath === "/me") {
          const actor = await actorFromRequest(req);
          if (!actor) {
            // Fall back to bearer-only authenticator behavior for compatibility.
            if (authenticator) {
              const bearerActor = authenticator.authenticate({ authorization: req.headers.authorization });
              if (bearerActor) {
                sendJson(res, 200, bearerActor);
                return;
              }
            }
            sendError(res, 401, "unauthorized", "Authentication required.");
            return;
          }
          sendJson(res, 200, actor);
          return;
        }

        if (requestPath.startsWith("/api/")) {
          notFound(res, method, requestPath);
          return;
        }
        await serveDashboard(res, requestPath);
      } catch (error) {
        logger.error("request_failed", { requestId, error: error instanceof Error ? error.message : String(error) });
        sendError(res, 500, "internal_server_error", "Internal server error.");
      }
    })();
  });
}

export async function startApi(options: ApiOptions = {}): Promise<http.Server> {
  const logger = options.logger ?? createLogger("api");
  const port = options.port ?? Number.parseInt(process.env.PORT ?? "3000", 10);
  const host = options.host ?? process.env.HOST ?? "127.0.0.1";
  let client: Client | undefined;
  if (options.databaseUrl) {
    client = new Client({ connectionString: options.databaseUrl });
    await client.connect();
  }
  const server = createApiServer({
    ...options,
    dashboardStore: options.dashboardStore ?? (client ? createPgDashboardStore(client) : createMemoryDashboardStore()),
    sessionStore: options.sessionStore ?? (client ? createPgSessionStore(client) : createMemorySessionStore()),
  });
  if (client) {
    server.on("close", () => {
      void client!.end().catch(() => undefined);
    });
  }
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  logger.info("api started", { host, port, dashboard: "enabled" });
  return server;
}

if (process.argv[1]?.endsWith("app/api.js")) {
  const databaseUrl = process.env.DATABASE_URL;
  const authenticator = createAuthenticator({
    ownerToken: process.env.OURO_OWNER_TOKEN ?? process.env.OWNER_TOKEN,
    workerToken: process.env.OURO_WORKER_TOKEN ?? process.env.WORKER_TOKEN,
    integrationToken: process.env.OURO_INTEGRATION_TOKEN ?? process.env.INTEGRATION_TOKEN,
  });
  const server = await startApi({ databaseUrl, authenticator });
  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

function contentTypeFor(filePath: string): string {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".json")) return "application/json";
  if (filePath.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

