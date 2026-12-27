import { NextResponse, type NextRequest } from "next/server";

/**
 * Phase 6 closed-beta edge controls (Next 16 proxy convention).
 * In-memory per-IP budgets for sensitive API routes; security headers on all matched paths.
 */

const WINDOW_MS = 60_000;
const budgets = new Map<string, { count: number; resetAt: number }>();

const ROUTE_LIMITS: Array<{ prefix: string; limit: number }> = [
  { prefix: "/api/auth/", limit: 30 },
  { prefix: "/api/trade/", limit: 60 },
  { prefix: "/api/admin/", limit: 20 },
];

function clientIp(request: NextRequest): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

function take(key: string, limit: number, now: number): boolean {
  const row = budgets.get(key);
  if (!row || row.resetAt <= now) {
    budgets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (row.count >= limit) return false;
  row.count += 1;
  return true;
}

function corsHeaders(request: NextRequest): HeadersInit {
  const origin = request.headers.get("origin");
  const allowed = process.env.CORS_ALLOWED_ORIGINS?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const headers: Record<string, string> = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
  };
  if (origin && allowed && allowed.includes(origin)) {
    headers["access-control-allow-origin"] = origin;
    headers["access-control-allow-credentials"] = "true";
    headers["vary"] = "Origin";
  }
  return headers;
}

export function proxy(request: NextRequest) {
  const now = Date.now();
  const path = request.nextUrl.pathname;
  const security = corsHeaders(request);

  if (request.method === "OPTIONS") {
    return new NextResponse(null, {
      status: 204,
      headers: {
        ...security,
        "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
        "access-control-allow-headers": "content-type, authorization",
      },
    });
  }

  for (const rule of ROUTE_LIMITS) {
    if (!path.startsWith(rule.prefix)) continue;
    const key = `${clientIp(request)}:${rule.prefix}`;
    if (!take(key, rule.limit, now)) {
      return NextResponse.json(
        { error: "rate limited" },
        { status: 429, headers: { ...security, "retry-after": "60" } },
      );
    }
  }

  const res = NextResponse.next();
  for (const [k, v] of Object.entries(security)) res.headers.set(k, v);
  return res;
}

export const config = {
  matcher: ["/api/:path*", "/((?!_next/static|_next/image|favicon.ico).*)"],
};
