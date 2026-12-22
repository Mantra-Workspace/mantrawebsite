import { getRequest } from "@tanstack/react-start/server";

// A simple brake on guessing and spam. Counts live in this server's memory, so with several
// servers each keeps its own count. Limits that must be exact (PIN tries) are in the database.

const hits = new Map<string, { count: number; until: number }>();
const MAX_KEYS = 20_000;

/** True when `key` is still under `max` in the current window. */
export function underLimit(key: string, max: number, windowMs: number, now = Date.now()) {
  const hit = hits.get(key);
  if (hit && hit.until > now) return ++hit.count <= max;
  if (hits.size >= MAX_KEYS) {
    for (const [k, h] of hits) if (h.until <= now) hits.delete(k);
    if (hits.size >= MAX_KEYS) hits.clear();
  }
  hits.set(key, { count: 1, until: now + windowMs });
  return true;
}

/** The visitor's address as the hosting edge reports it. */
function visitor() {
  const h = getRequest().headers;
  return (
    h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "unknown"
  );
}

/** Stops with a clear message once someone does `action` too often. Counts per account or address. */
export function limit(action: string, max: number, minutes: number, userId?: string) {
  if (!underLimit(`${action}:${userId ?? visitor()}`, max, minutes * 60_000))
    throw new Error("Too many tries. Wait a few minutes and try again.");
}
