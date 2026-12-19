// Dev-only local admin login. Nothing here is used in a production build.
// The login only appears when the app runs in Vite dev mode on localhost / 127.0.0.1.

export const LOCAL_ADMIN_EMAIL = "admin@mantra.local";
export const LOCAL_ADMIN_PASSWORD = "mantra-local-admin";
export const LOCAL_ADMIN_NAME = "Local Admin";
export const LOCAL_ADMIN_ID = "11111111-1111-4111-8111-111111111111";
export const LOCAL_WORKSPACE_ID = "22222222-2222-4222-8222-222222222222";

export const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]", "::1"];

/** True only in the local dev server with Vite dev mode on. */
export function isLocalDevClient() {
  if (!import.meta.env.DEV) return false;
  if (typeof window === "undefined") return false;
  return LOCAL_HOSTS.includes(window.location.hostname);
}
