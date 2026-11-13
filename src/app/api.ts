import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { createMemoryDashboardStore, createPgDashboardStore, type DashboardStore } from "./dashboardStore.js";
import { internalError, methodNotAllowed, notFound, sendError, sendJson } from "./http.js";
import { createLogger, type Logger } from "./logging.js";
import type { Authenticator } from "./auth.js";

export interface ApiOptions {
  /** Port to bind. Defaults to 3000 for local development. */
  port?: number;
  host?: string;
  logger?: Logger;
  /** Optional bearer-token authenticator for protected routes. */
  authenticator?: Authenticator;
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

  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const requestPath = url.pathname;
    res.setHeader("X-Request-Id", randomUUID());
    logger.info("request", { method: req.method, path: requestPath });

    void (async () => {
      try {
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

        if (req.method !== "GET") {
          methodNotAllowed(res);
          return;
        }
        if (requestPath === "/health") {
          sendJson(res, 200, { status: "ok" });
          return;
        }
        if (requestPath === "/ready") {
          const status = await dashboardStore.status();
          sendJson(res, 200, { status: status.database === "ready" ? "ready" : "not-ready", checks: { database: status.database } });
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
        if (requestPath === "/me") {
          if (!options.authenticator) {
            sendError(res, 503, "authenticator_not_configured", "Authentication is not configured.");
            return;
          }
          const actor = options.authenticator.authenticate({ authorization: req.headers.authorization });
          if (!actor) {
            sendError(res, 401, "unauthorized", "Authentication required.");
            return;
          }
          sendJson(res, 200, actor);
          return;
        }
        if (requestPath.startsWith("/api/")) {
          notFound(res, req.method ?? "", requestPath);
          return;
        }
        await serveDashboard(res, requestPath);
      } catch (error) {
        internalError(res, error);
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
  const server = await startApi({ databaseUrl });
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

