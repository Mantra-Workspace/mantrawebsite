import { createClient } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "./public-env.server";
import { hasLocalSessionCookie, localSupabase } from "./local-dev.server";

// Server-only Supabase clients. This file must never be imported from browser code
// (the .server.ts suffix keeps it out of client bundles).

/** New Supabase keys (sb_...) are not JWTs: send them only as the apikey header. */
function keyFetch(key: string): typeof fetch {
  const isNew = key.startsWith("sb_secret_") || key.startsWith("sb_publishable_");
  return (input, init) => {
    const headers = new Headers(init?.headers);
    if (isNew && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  };
}

const url = () => {
  const u = supabaseUrl();
  if (!u) throw new Error("Account connection is not configured.");
  return u;
};

/** Anonymous client: same rights as a signed-out visitor. */
export function anonClient() {
  const key = supabasePublishableKey();
  if (!key) throw new Error("Account connection is not configured.");
  return createClient(url(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: keyFetch(key) },
  });
}

/**
 * Service-role client: bypasses row level security. Use for server-only actions.
 * With `actingUser`, database functions see that user as the caller (public.mantra_uid()),
 * so permission checks inside the database work for website (cookie) logins too.
 */
export function serviceClient(actingUser?: string) {
  // Dev-only local mock: used when a local admin signed in on localhost in dev mode.
  if (hasLocalSessionCookie()) {
    return localSupabase() as unknown as ReturnType<typeof createClient>;
  }
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!key) throw new Error("The server is missing SUPABASE_SERVICE_ROLE_KEY.");
  return createClient(url(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: keyFetch(key),
      ...(actingUser ? { headers: { "x-mantra-user": actingUser } } : {}),
    },
  });
}

/** Which sign-in providers are switched on in Supabase Auth (public information). */
export async function authProviders(): Promise<Record<string, boolean>> {
  const key = supabasePublishableKey() ?? "";
  const res = await fetch(`${url()}/auth/v1/settings`, { headers: { apikey: key } });
  if (!res.ok) return {};
  const body = (await res.json()) as { external?: Record<string, boolean> };
  return body.external ?? {};
}

/** Compares two strings in constant time so the setup key can't be guessed by timing. */
export function safeEqual(a: string, b: string) {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
