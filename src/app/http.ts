import http from "node:http";

export interface ApiErrorBody {
  code: string;
  message: string;
}

export function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

export function sendError(
  res: http.ServerResponse,
  status: number,
  code: string,
  message: string,
): void {
  sendJson(res, status, { error: { code, message } });
}

export function methodNotAllowed(res: http.ServerResponse): void {
  sendError(res, 405, "method_not_allowed", "Method not allowed.");
}

export function notFound(res: http.ServerResponse, method: string, path: string): void {
  sendError(res, 404, "not_found", `No route for ${method} ${path}.`);
}

export function internalError(res: http.ServerResponse, error: unknown): void {
  sendError(
    res,
    500,
    "internal_server_error",
    error instanceof Error ? error.message : String(error),
  );
}
