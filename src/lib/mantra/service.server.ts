import { createClient } from "@supabase/supabase-js";

// Server-only Supabase clients. This file must never be imported from browser code
// (the .server.ts suffix keeps it out of client bundles).

const url = () => {
  const u = process.env["SUPABASE_URL"];
  if (!u) throw new Error("Account connection is not configured.");
  return u;
};

/** Anonymous client: same rights as a signed-out visitor. */
export function anonClient() {
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_ANON_KEY"];
  if (!key) throw new Error("Account connection is not configured.");
  return createClient(url(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Service-role client: bypasses row level security. Use for the few server-only actions. */
export function serviceClient() {
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!key) throw new Error("The server is missing SUPABASE_SERVICE_ROLE_KEY.");
  return createClient(url(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Which sign-in providers are switched on in Supabase Auth (public information). */
export async function authProviders(): Promise<Record<string, boolean>> {
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_ANON_KEY"] ?? "";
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
