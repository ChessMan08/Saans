/** Request guard shared by every API route: same-origin check plus a small bounded rate limiter. */

const WINDOW_MS = 60_000;
const LIMIT = 30;
const MAX_KEYS = 1000;

const windows = new Map<string, { count: number; resetAt: number }>();

/**
 * Fixed-window limiter, per server instance. The Map is capped at MAX_KEYS and
 * evicts from the front (oldest window first, which is also the first to
 * expire), so memory stays bounded however many callers arrive.
 */
function allowed(key: string, now = Date.now()): boolean {
  const current = windows.get(key);
  if (current && current.resetAt > now) {
    current.count++;
    return current.count <= LIMIT;
  }
  windows.delete(key);
  if (windows.size >= MAX_KEYS) {
    const oldest = windows.keys().next().value;
    if (oldest !== undefined) windows.delete(oldest);
  }
  windows.set(key, { count: 1, resetAt: now + WINDOW_MS });
  return true;
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
}

/** Returns an error Response when the request should be refused, otherwise null. */
export function guard(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const crossSite = site ? site !== "same-origin" && site !== "none" : origin !== null && new URL(origin).host !== request.headers.get("host");
  if (crossSite) return json({ error: "Cross-site requests are not allowed." }, 403);

  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!allowed(ip.slice(0, 64))) return json({ error: "Too many requests. Please wait a minute." }, 429, { "retry-after": "60" });
  return null;
}
