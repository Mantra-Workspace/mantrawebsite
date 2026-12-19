import { createMiddleware } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "./mantra/public-env.server";
import { getSessionFromRequest, loadSessionUser, type SessionUser } from "./mantra/oauth.server";
import { serviceClient } from "./mantra/service.server";
import { LOCAL_ADMIN_ID } from "./mantra/local-dev";
import { isLocalDevRequest, localSupabase } from "./mantra/local-dev.server";

// Server-function auth. Two kinds of sign-in are accepted:
// 1. Our own signed session cookie (Discord / Roblox OAuth handled by the website).
//    Those users are read from the Supabase user directory with the service-role client,
//    so row level security is bypassed and every workspace handler checks roles in code.
// 2. A Supabase bearer token (email/password accounts), which keeps using RLS.
export const requireMantraAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const request = getRequest();

  const session = await getSessionFromRequest(request);
  if (session) {
    const user = await loadSessionUser(session.uid);
    if (!user) throw new Error("Please sign in again.");
    setResponseHeader("Cache-Control", "private, no-store");
    // Dev-only local admin session: use the seeded in-memory mock instead of Supabase.
    if (session.uid === LOCAL_ADMIN_ID && isLocalDevRequest()) {
      return next({
        context: {
          supabase: localSupabase() as unknown as ReturnType<typeof serviceClient>,
          userId: user.id,
          user,
          session: "cookie" as "cookie" | "supabase",
        },
      });
    }
    return next({
      context: {
        supabase: serviceClient(user.id),
        userId: user.id,
        user,
        session: "cookie" as "cookie" | "supabase",
      },
    });
  }

  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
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
  const su = data.user;
  const user: SessionUser = {
    id: su.id,
    email: su.email ?? null,
    user_metadata: (su.user_metadata ?? {}) as Record<string, unknown>,
    identities: (su.identities ?? []).map((i) => ({
      provider: i.provider,
      id: i.id,
      identity_data: (i.identity_data ?? {}) as Record<string, unknown>,
    })),
  };
  setResponseHeader("Cache-Control", "private, no-store");
  return next({
    context: {
      supabase: client,
      userId: user.id,
      user,
      session: "supabase" as "cookie" | "supabase",
    },
  });
});
