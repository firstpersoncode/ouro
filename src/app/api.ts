import http from "node:http";
import { randomUUID } from "node:crypto";
import { internalError, methodNotAllowed, notFound, sendError, sendJson } from "./http.js";
import { createLogger, type Logger } from "./logging.js";
import type { Authenticator } from "./auth.js";

export interface ApiOptions {
  /** Port to bind. Defaults to 3000 for local development. */
  port?: number;
  logger?: Logger;
  /** Optional bearer-token authenticator for protected routes. */
  authenticator?: Authenticator;
}

export function createApiServer(options: ApiOptions = {}): http.Server {
  const logger = options.logger ?? createLogger("api");
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    res.setHeader("X-Request-Id", randomUUID());
    logger.info("request", { method: req.method, path });

    if (req.method !== "GET") {
      methodNotAllowed(res);
      return;
    }
    if (path === "/health") {
      sendJson(res, 200, { status: "ok" });
      return;
    }
    if (path === "/ready") {
      // Readiness is intentionally incomplete until the database and migrations
      // are wired into the application in a later phase.
      sendJson(res, 200, { status: "ready", checks: { database: "not-configured" } });
      return;
    }
    if (path === "/me") {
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
    notFound(res, req.method ?? "", path);
  });
}

export async function startApi(options: ApiOptions = {}): Promise<http.Server> {
  const logger = options.logger ?? createLogger("api");
  const port = options.port ?? Number.parseInt(process.env.PORT ?? "3000", 10);
  const server = createApiServer(options);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => {
      server.off("error", reject);
      resolve();
    });
  });
  logger.info("api started", { port });
  return server;
}

if (process.argv[1]?.endsWith("app/api.js")) {
  const server = await startApi();
  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
