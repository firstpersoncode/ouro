import { NextResponse } from "next/server";

const BACKEND_URL = process.env.BACKEND_URL ?? process.env.OURO_API_URL ?? "http://127.0.0.1:3000";

export async function GET() {
  const response = await fetch(new URL("/health", BACKEND_URL));
  const body = await response.text();
  return new NextResponse(body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("Content-Type") ?? "application/json" },
  });
}
