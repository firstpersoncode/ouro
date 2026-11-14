import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import express, { type Request, type Response, type NextFunction } from "express";
import { createMemoryDashboardStore, createPgDashboardStore, type DashboardStore } from "../store/dashboardStore.js";
import { methodNotAllowed, notFound, sendError, sendJson } from "./http.js";
import { createLogger, type Logger } from "./logging.js";
import { createAuthenticator } from "./auth.js";
import type { Authenticator } from "./auth.js";
import { createMemorySessionStore, createPgSessionStore, type SessionStore } from "../store/sessions.js";

export interface ApiOptions {
  port?: number;
  host?: string;
  logger?: Logger;
  authenticator?: Authenticator;
  sessionStore?: SessionStore;
  dashboardStore?: DashboardStore;
  dashboardDir?: string;
  allowedOrigin?: string;
  allowedOrigins?: string | string[];
  corsOrigin?: string;
  corsOrigins?: string | string[];
  dashboardOrigin?: string;
  csrfToken?: string;
  csrfSecret?: string;
  csrf?: string;
  databaseUrl?: string;
}

function normalizeOrigins(value: string | string[] | undefined): string[] {
  if (!value) return [];
  const values = Array.isArray(value) ? value : String(value).split(",");
  return values.map((item) => item.trim()).filter(Boolean);
}

function contentTypeFor(filePath: string): string {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".json")) return "application/json";
  if (filePath.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

export function createApiServer(options: ApiOptions = {}): http.Server {
  const logger = options.logger ?? createLogger("api");
  const dashboardStore = options.dashboardStore ?? createMemoryDashboardStore();
  const dashboardDir = options.dashboardDir ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dashboard");

  const allowedOrigins = normalizeOrigins(
    options.allowedOrigins ??
      options.allowedOrigin ??
      options.corsOrigins ??
      options.corsOrigin ??
      options.dashboardOrigin ??
      process.env.OURO_DASHBOARD_ORIGIN,
  );
  const csrfToken =
    options.csrfToken ??
    options.csrfSecret ??
    options.csrf ??
    process.env.OURO_CSRF_TOKEN ??
    "";

  const authenticator = options.authenticator;
  const sessionStore = options.sessionStore ?? createMemorySessionStore();

  const app = express();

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

  async function readJsonBody(req: Request, res: Response): Promise<Record<string, unknown> | null> {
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

  async function actorFromRequest(req: Request) {
    if (authenticator) {
      const actor = authenticator.authenticate({ authorization: req.headers.authorization as string | undefined });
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

  function isSecureRequest(req: Request): boolean {
    if (req.headers["x-forwarded-proto"] === "https") return true;
    return Boolean((req.socket as { encrypted?: boolean }).encrypted);
  }

  function setSessionCookie(res: Response, token: string, req: Request): void {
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

  function clearSessionCookie(res: Response, req: Request): void {
    const parts = ["ouro_session=", "HttpOnly", "Path=/", "SameSite=Lax", "Max-Age=0"];
    if (isSecureRequest(req)) parts.push("Secure");
    res.setHeader("Set-Cookie", parts.join("; "));
  }

  async function serveDashboard(res: Response, requestPath: string): Promise<void> {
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

  app.use(async (req: Request, res: Response, next: NextFunction) => {
    const requestId = randomUUID();
    res.setHeader("X-Request-Id", requestId);

    const method = req.method;
    const requestPath = req.path;
    const actor = await actorFromRequest(req).catch(() => null);
    (req as Request & { actor?: unknown }).actor = actor;
    logger.info("request", {
      requestId,
      method,
      path: requestPath,
      actorId: (actor as { id?: string } | null)?.id ?? null,
      actorRole: (actor as { role?: string } | null)?.role ?? null,
    });

    const origin = req.headers.origin;
    if (origin) {
      if (method === "OPTIONS") {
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

    if (method !== "GET" && method !== "POST" && method !== "OPTIONS") {
      methodNotAllowed(res);
      return;
    }

    next();
  });

  app.get("/health", (_req, res) => {
    sendJson(res, 200, { status: "ok" });
  });

  app.get("/ready", async (_req, res) => {
    try {
      const status = await dashboardStore.status();
      sendJson(res, 200, { status: status.database === "ready" ? "ready" : "not-ready", checks: { database: status.database } });
    } catch {
      sendJson(res, 200, { status: "not-ready", checks: { database: "not-ready" } });
    }
  });

  const handleAuthLogin = async (req: Request, res: Response) => {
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
    const actor = authenticator.authenticate({ authorization: authorization as string | undefined });
    if (!actor || actor.role !== "owner") {
      sendError(res, 401, "unauthorized", "Authentication required.");
      return;
    }
    const sessionToken = await sessionStore.createSession(actor);
    setSessionCookie(res, sessionToken, req);
    sendJson(res, 200, actor);
  };

  app.post(["/api/auth/login", "/api/login", "/login"], async (req, res) => {
    await handleAuthLogin(req, res);
  });

  app.post(["/api/auth/logout", "/api/logout", "/logout"], async (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.ouro_session) await sessionStore.revokeSession(cookies.ouro_session);
    clearSessionCookie(res, req);
    res.statusCode = 204;
    res.end();
  });

  app.get(["/api/auth/session", "/api/session"], async (req, res) => {
    const actor = await actorFromRequest(req);
    if (!actor) {
      sendError(res, 401, "unauthorized", "Authentication required.");
      return;
    }
    sendJson(res, 200, actor);
  });

  app.get(["/api/status", "/api/documents", "/api/conversations"], async (req, res) => {
    const actor = (req as Request & { actor?: unknown }).actor as { role?: string } | null ?? await actorFromRequest(req);
    if (!actor) {
      sendError(res, 401, "unauthorized", "Authentication required.");
      return;
    }
    if (actor.role !== "owner") {
      sendError(res, 403, "forbidden", "Insufficient role.");
      return;
    }
    if (req.path === "/api/status") {
      sendJson(res, 200, await dashboardStore.status());
      return;
    }
    if (req.path === "/api/documents") {
      sendJson(res, 200, await dashboardStore.listDocuments());
      return;
    }
    if (req.path === "/api/conversations") {
      sendJson(res, 200, await dashboardStore.listConversations());
      return;
    }
  });

  app.all("/me", async (req, res) => {
    const actor = (req as Request & { actor?: unknown }).actor as { id?: string; role?: string } | null ?? await actorFromRequest(req);
    if (!actor) {
      if (authenticator) {
        const bearerActor = authenticator.authenticate({ authorization: req.headers.authorization as string | undefined });
        if (bearerActor) {
          sendJson(res, 200, bearerActor);
          return;
        }
      }
      sendError(res, 401, "unauthorized", "Authentication required.");
      return;
    }
    sendJson(res, 200, actor);
  });

  app.use("/api", (req, res) => {
    notFound(res, req.method, req.path);
  });

  app.get(/.*/, async (req, res) => {
    await serveDashboard(res, req.path);
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    logger.error("request_failed", { error: error instanceof Error ? error.message : String(error) });
    if (!res.headersSent) sendError(res, 500, "internal_server_error", "Internal server error.");
  });

  return http.createServer(app);
}

export async function startApi(options: ApiOptions = {}): Promise<http.Server> {
  const logger = options.logger ?? createLogger("api");
  const port = options.port ?? Number.parseInt(process.env.PORT ?? "3000", 10);
  const host = options.host ?? process.env.HOST ?? "127.0.0.1";
  let client: Client | undefined;
  const resolvedDatabaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
  if (resolvedDatabaseUrl) {
    client = new Client({ connectionString: resolvedDatabaseUrl });
    await client.connect();
  }
  const server = createApiServer({
    ...options,
    databaseUrl: resolvedDatabaseUrl,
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
    ownerToken: process.env.OURO_OWNER_TOKEN,
    workerToken: process.env.OURO_WORKER_TOKEN,
    integrationToken: process.env.OURO_INTEGRATION_TOKEN,
  });
  const server = await startApi({ databaseUrl, authenticator });
  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}


