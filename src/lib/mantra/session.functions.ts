import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { anonClient } from "./service.server";
import {
  clearPendingCookieHeader,
  clearSessionCookieHeader,
  emailConnectCookie,
  emailConnectState,
  getPendingLogin,
  getSessionFromRequest,
  loadSessionUser,
  mustConnect,
  pendingPinLogin,
  sessionRevoked,
  sessionCookieHeader,
} from "./oauth.server";
import { checkPin, hasPin } from "./pin.server";
import { limit } from "./rate-limit.server";
import { requireMantraAuthConnecting, tokenSignedInAt } from "../mantra-auth.server";
import { activeSuspension, readModeration, type Suspension } from "./account-mod";
import {
  LOCAL_ADMIN_EMAIL,
  LOCAL_ADMIN_ID,
  LOCAL_ADMIN_PASSWORD,
  LOCAL_WORKSPACE_ID,
} from "./local-dev";
import { isLocalDevRequest } from "./local-dev.server";

/** Dev-only one-click / email+password local admin sign-in (localhost + dev mode only). */
export const localLogin = createServerFn({ method: "POST" })
  .inputValidator(
    z
      .object({ email: z.string().optional(), password: z.string().optional() })
      .optional(),
  )
  .handler(async ({ data }) => {
    const request = getRequest();
    if (!isLocalDevRequest()) {
      throw new Error("Local login is only available in local development on localhost.");
    }
    if (data?.email !== undefined && data.email.trim().toLowerCase() !== LOCAL_ADMIN_EMAIL) {
      throw new Error(`Use the local admin email: ${LOCAL_ADMIN_EMAIL}.`);
    }
    if (data?.password !== undefined && data.password !== LOCAL_ADMIN_PASSWORD) {
      throw new Error("That local admin password is not correct.");
    }
    setResponseHeader("Cache-Control", "private, no-store");
    setResponseHeader("Set-Cookie", await sessionCookieHeader(LOCAL_ADMIN_ID, "discord", request));
    return { ok: true, workspaceId: LOCAL_WORKSPACE_ID };
  });

export type SessionUserInfo = {
  id: string;
  email: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  user_metadata: { [key: string]: any };
  suspension: Suspension | null;
  /** An email account that still has to connect Roblox and Discord. */
  mustConnect: boolean;
};

/** The signed-in user from our own session cookie, or from a Supabase session (email login). */
export const getSessionUser = createServerFn({ method: "GET" }).handler(async () => {
  const request = getRequest();
  setResponseHeader("Cache-Control", "private, no-store");
  const session = await getSessionFromRequest(request);
  if (session) {
    try {
      const user = await loadSessionUser(session);
      if (user) {
        return {
          user: {
            id: user.id,
            email: user.email,
            user_metadata: user.user_metadata as { [key: string]: unknown },
            suspension: user.suspension,
            mustConnect: false,
          } satisfies SessionUserInfo,
        };
      }
    } catch {
      /* fall through to the Supabase session check */
    }
  }
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (token) {
    try {
      const { data } = await anonClient().auth.getUser(token);
      if (data.user) {
        const connect = mustConnect(data.user.app_metadata);
        // Signed out everywhere, or left before typing the PIN: the browser drops this sign-in.
        const over =
          sessionRevoked(data.user.app_metadata, tokenSignedInAt(token)) ||
          (!!process.env["SUPABASE_SERVICE_ROLE_KEY"] && !connect && (await hasPin(data.user.id)));
        if (over) return { user: null as SessionUserInfo | null, ended: true };
        return {
          user: {
            id: data.user.id,
            email: data.user.email ?? null,
            user_metadata: (data.user.user_metadata ?? {}) as { [key: string]: unknown },
            suspension: activeSuspension(readModeration(data.user.app_metadata)),
            mustConnect: connect,
          } satisfies SessionUserInfo,
        };
      }
    } catch {
      /* not signed in */
    }
  }
  return { user: null as SessionUserInfo | null };
});

/** Clears our own session cookie and any half-finished sign-in. */
export const logoutSession = createServerFn({ method: "POST" }).handler(async () => {
  const request = getRequest();
  setResponseHeader("Set-Cookie", [
    clearSessionCookieHeader(request),
    clearPendingCookieHeader(request),
  ]);
  return { ok: true };
});

/** A sign-in that is half done: which provider is still needed, or that the PIN is. */
export const getLoginState = createServerFn({ method: "GET" }).handler(async () => {
  setResponseHeader("Cache-Control", "private, no-store");
  return { pending: await getPendingLogin(getRequest()) };
});

/** Email accounts: whether Roblox and Discord are still to connect, and which half is done. */
export const getConnectState = createServerFn({ method: "GET" })
  .middleware([requireMantraAuthConnecting])
  .handler(async ({ context }) => ({
    needed: context.mustConnect,
    done: context.mustConnect ? await emailConnectState(getRequest(), context.userId) : null,
  }));

/** Email accounts: remember who is connecting before the browser leaves for Discord or Roblox. */
export const startConnect = createServerFn({ method: "POST" })
  .middleware([requireMantraAuthConnecting])
  .inputValidator(z.object({ next: z.string().max(500) }))
  .handler(async ({ context, data }) => {
    if (context.user.suspension) throw new Error("Your Mantra account is suspended.");
    if (!context.mustConnect) return { needed: false };
    setResponseHeader(
      "Set-Cookie",
      await emailConnectCookie(getRequest(), context.userId, data.next),
    );
    return { needed: true };
  });

/** Starts the sign-in again from the first provider. */
export const cancelLogin = createServerFn({ method: "POST" }).handler(async () => {
  setResponseHeader("Set-Cookie", clearPendingCookieHeader(getRequest()));
  return { ok: true };
});

/** The last step of signing in for accounts with a PIN. */
export const submitLoginPin = createServerFn({ method: "POST" })
  .inputValidator(z.object({ pin: z.string().regex(/^\d{4,8}$/, "Enter your PIN.") }))
  .handler(async ({ data }) => {
    limit("pin", 30, 15);
    const request = getRequest();
    const pending = await pendingPinLogin(request);
    if (!pending) throw new Error("Your sign-in expired. Start again.");
    const r = await checkPin(pending.uid, data.pin);
    if (!r.ok) throw new Error(r.error ?? "That PIN isn't right.");
    setResponseHeader("Set-Cookie", [
      clearPendingCookieHeader(request),
      await sessionCookieHeader(pending.uid, pending.provider, request),
    ]);
    return { next: pending.next };
  });
