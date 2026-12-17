// The Supabase URL and publishable key are public values (they also ship to the browser).
// Hosts like Vercel don't load .env at runtime, so fall back to the copies Vite inlines at
// build time. Secret keys (service role, setup key) never fall back: set them on the host.
export function supabaseUrl() {
  return (
    process.env["SUPABASE_URL"] ?? (import.meta.env["VITE_SUPABASE_URL"] as string | undefined)
  );
}
export function supabasePublishableKey() {
  return (
    process.env["SUPABASE_PUBLISHABLE_KEY"] ??
    process.env["SUPABASE_ANON_KEY"] ??
    (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined)
  );
}
