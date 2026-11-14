import { NextResponse } from "next/server";
import { BACKEND_URL } from "../../lib/env";

export async function GET() {
  const response = await fetch(new URL("/health", BACKEND_URL));
  const body = await response.text();
  return new NextResponse(body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("Content-Type") ?? "application/json" },
  });
}
