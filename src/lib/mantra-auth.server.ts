import { createMiddleware } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "./mantra/public-env.server";
import {
  getSessionFromRequest,
  loadSessionUser,
  mustConnect,
  sessionRevoked,
  type SessionUser,
} from "./mantra/oauth.server";
import { CONNECT_FIRST, trustedMetadata } from "./mantra/connected";
import { hasPin } from "./mantra/pin.server";
import { serviceClient } from "./mantra/service.server";
import { activeSuspension, readModeration } from "./mantra/account-mod";
import { LOCAL_ADMIN_ID } from "./mantra/local-dev";
import { isLocalDevRequest, localSupabase } from "./mantra/local-dev.server";

// Server-function auth. Two kinds of sign-in are accepted:
// 1. Our own signed session cookie (Discord / Roblox OAuth handled by the website).
// 2. A Supabase bearer token (email/password accounts), checked with Supabase on every request.
// Both then use the service-role client, so row level security is bypassed and every handler
// checks roles in code. Browsers get no rights on the tables themselves (docs/database.sql).

/** When someone typed their password, from a token Supabase has already checked. */
export function tokenSignedInAt(token: string) {
  try {
    const part = (token.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(part)) as { amr?: { timestamp?: number }[]; iat?: number };
    const times = (claims.amr ?? []).map((a) => a.timestamp).filter((t) => typeof t === "number");
    return (times.length ? Math.max(...(times as number[])) : (claims.iat ?? 0)) * 1000;
  } catch {
    return 0;
  }
}

async function signedIn() {
  const request = getRequest();

  const session = await getSessionFromRequest(request);
  if (session) {
    const user = await loadSessionUser(session);
    if (!user) throw new Error("Please sign in again.");
    setResponseHeader("Cache-Control", "private, no-store");
    // Dev-only local admin session: use the seeded in-memory mock instead of Supabase.
    if (session.uid === LOCAL_ADMIN_ID && isLocalDevRequest()) {
      return {
        mustConnect: false,
        pinNeeded: false,
        supabase: localSupabase() as unknown as ReturnType<typeof serviceClient>,
        userId: user.id,
        user,
        session: "cookie" as "cookie" | "supabase",
      };
    }
    return {
      mustConnect: false,
      pinNeeded: false,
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
  if (sessionRevoked(su.app_metadata, tokenSignedInAt(token)))
    throw new Error("Please sign in again.");
  const user: SessionUser = {
    id: su.id,
    email: su.email ?? null,
    suspension: activeSuspension(readModeration(su.app_metadata)),
    user_metadata: trustedMetadata(su),
    identities: (su.identities ?? []).map((i) => ({
      provider: i.provider,
      id: i.id,
      identity_data: (i.identity_data ?? {}) as Record<string, unknown>,
    })),
  };
  setResponseHeader("Cache-Control", "private, no-store");
  // A server without the admin key (local development) can only use the person's own rights.
  const full = !!process.env["SUPABASE_SERVICE_ROLE_KEY"];
  const connect = mustConnect(su.app_metadata);
  return {
    mustConnect: connect,
    // Entering the PIN gives this browser our own session cookie, so a token alone never counts.
    // Accounts that still have to connect are asked for it at the end of that.
    pinNeeded: full && !connect && (await hasPin(user.id)),
    supabase: full ? serviceClient(user.id) : (client as unknown as ReturnType<typeof serviceClient>),
    userId: user.id,
    user,
    session: "supabase" as "cookie" | "supabase",
  };
}

/** The error for an email sign-in that still has to enter its PIN. */
export const PIN_FIRST = "Log in again and enter your PIN.";

async function signedInWithPin() {
  const context = await signedIn();
  if (context.pinNeeded) throw new Error(PIN_FIRST);
  return context;
}

/** The normal check. Suspended accounts, and email accounts that still have to connect, stop here. */
export const requireMantraAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const context = await signedInWithPin();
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
  async ({ next }) => next({ context: await signedInWithPin() }),
);

/** Only for the PIN step of an email sign-in. */
export const requireMantraAuthBeforePin = createMiddleware({ type: "function" }).server(
  async ({ next }) => next({ context: await signedIn() }),
);
