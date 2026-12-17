import { createMiddleware } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "./mantra/public-env.server";

// The client is intentionally untyped: the Mantra v2 tables (docs/database.sql) are not in the
// generated Database type yet. Rows are cast to the interfaces in src/lib/mantra/types.ts.
// Every query runs as the signed-in user, so row level security is the access boundary.
export const requireMantraAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const token = getRequest()
    .headers.get("authorization")
    ?.replace(/^Bearer /, "");
  if (!token) throw new Error("Sign in to continue.");
  const url = supabaseUrl();
  const key = supabasePublishableKey();
  if (!url || !key) throw new Error("Account connection is not configured.");
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new Error("Please sign in again.");
  setResponseHeader("Cache-Control", "private, no-store");
  return next({ context: { supabase: client, userId: data.user.id, user: data.user } });
});
