import { NextRequest, NextResponse } from "next/server";

const BACKEND_URL = process.env.BACKEND_URL ?? process.env.OURO_API_URL ?? "http://127.0.0.1:3000";
const CSRF_TOKEN = process.env.CSRF_TOKEN ?? process.env.OURO_CSRF_TOKEN ?? "";
const DASHBOARD_ORIGIN =
  process.env.DASHBOARD_ORIGIN ?? process.env.NEXT_PUBLIC_DASHBOARD_ORIGIN ?? "http://localhost:3001";
const BACKEND_TOKEN = process.env.BACKEND_TOKEN ?? process.env.OURO_BACKEND_TOKEN ?? "";
const SESSION_COOKIE = "ouro_session";

const PUBLIC_AUTH_PATHS = new Set([
  "/api/auth/login",
  "/api/login",
  "/api/auth/logout",
  "/api/logout",
  "/api/auth/session",
  "/api/session",
]);

async function hasValidSession(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return false;
  try {
    const response = await fetch(new URL("/api/auth/session", BACKEND_URL), {
      method: "GET",
      headers: {
        cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
        origin: DASHBOARD_ORIGIN,
        ...(CSRF_TOKEN ? { "x-csrf-token": CSRF_TOKEN } : {}),
      },
      cache: "no-store",
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function proxy(request: NextRequest, segments: string[] | undefined) {
  const pathname = "/api/" + (segments?.length ? segments.join("/") : "");
  const url = new URL(pathname, BACKEND_URL);
  request.nextUrl.searchParams.forEach((value, key) => url.searchParams.append(key, value));

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  const accept = request.headers.get("accept");
  if (accept) headers.set("accept", accept);
  headers.set("origin", DASHBOARD_ORIGIN);
  if (CSRF_TOKEN) headers.set("x-csrf-token", CSRF_TOKEN);

  const isAuthRoute = PUBLIC_AUTH_PATHS.has(pathname);
  if (!isAuthRoute && BACKEND_TOKEN && (await hasValidSession(request))) {
    headers.set("authorization", `Bearer ${BACKEND_TOKEN}`);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const response = await fetch(url, {
    method: request.method,
    headers,
    body,
    redirect: "manual",
  });

  const responseHeaders = new Headers();
  response.headers.forEach((value, key) => {
    if (key === "content-encoding" || key === "transfer-encoding") return;
    responseHeaders.set(key, value);
  });

  return new NextResponse(response.body, {
    status: response.status,
    headers: responseHeaders,
  });
}

type RouteContext = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}