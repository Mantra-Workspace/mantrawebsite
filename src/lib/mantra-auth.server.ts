import { createMiddleware } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "./mantra/public-env.server";
import {
  getSessionFromRequest,
  loadSessionUser,
  mustConnect,
  type SessionUser,
} from "./mantra/oauth.server";
import { CONNECT_FIRST } from "./mantra/connected";
import { serviceClient } from "./mantra/service.server";
import { activeSuspension, readModeration } from "./mantra/account-mod";
import { LOCAL_ADMIN_ID } from "./mantra/local-dev";
import { isLocalDevRequest, localSupabase } from "./mantra/local-dev.server";

// Server-function auth. Two kinds of sign-in are accepted:
// 1. Our own signed session cookie (Discord / Roblox OAuth handled by the website).
//    Those users are read from the Supabase user directory with the service-role client,
//    so row level security is bypassed and every workspace handler checks roles in code.
// 2. A Supabase bearer token (email/password accounts), which keeps using RLS.
async function signedIn() {
  const request = getRequest();

  const session = await getSessionFromRequest(request);
  if (session) {
    const user = await loadSessionUser(session.uid);
    if (!user) throw new Error("Please sign in again.");
    setResponseHeader("Cache-Control", "private, no-store");
    // Dev-only local admin session: use the seeded in-memory mock instead of Supabase.
    if (session.uid === LOCAL_ADMIN_ID && isLocalDevRequest()) {
      return {
        mustConnect: false,
        supabase: localSupabase() as unknown as ReturnType<typeof serviceClient>,
        userId: user.id,
        user,
        session: "cookie" as "cookie" | "supabase",
      };
    }
    return {
      mustConnect: false,
      supabase: serviceClient(user.id),
      userId: user.id,
      user,
      session: "cookie" as "cookie" | "supabase",
    };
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
    suspension: activeSuspension(readModeration(su.app_metadata)),
    user_metadata: (su.user_metadata ?? {}) as Record<string, unknown>,
    identities: (su.identities ?? []).map((i) => ({
      provider: i.provider,
      id: i.id,
      identity_data: (i.identity_data ?? {}) as Record<string, unknown>,
    })),
  };
  setResponseHeader("Cache-Control", "private, no-store");
  return {
    mustConnect: mustConnect(su.app_metadata),
    supabase: client,
    userId: user.id,
    user,
    session: "supabase" as "cookie" | "supabase",
  };
}

/** The normal check. Suspended accounts, and email accounts that still have to connect, stop here. */
export const requireMantraAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const context = await signedIn();
  if (context.user.suspension)
    throw new Error("Your Mantra account is suspended. Open Support Central to appeal.");
  if (context.mustConnect) throw new Error(CONNECT_FIRST);
  return next({ context });
});

/** For the screen where an email account connects Roblox and Discord. */
export const requireMantraAuthConnecting = createMiddleware({ type: "function" }).server(
  async ({ next }) => next({ context: await signedIn() }),
);

/** For support tickets and the inbox only: suspended people can still read those and appeal. */
export const requireMantraAuthAllowSuspended = createMiddleware({ type: "function" }).server(
  async ({ next }) => next({ context: await signedIn() }),
);
