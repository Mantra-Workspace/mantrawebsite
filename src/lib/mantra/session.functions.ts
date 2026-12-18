import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { anonClient } from "./service.server";
import {
  clearPendingCookieHeader,
  clearSessionCookieHeader,
  getPendingLogin,
  getSessionFromRequest,
  loadSessionUser,
  pendingPinLogin,
  sessionCookieHeader,
} from "./oauth.server";
import { checkPin } from "./pin.server";

export type SessionUserInfo = {
  id: string;
  email: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  user_metadata: { [key: string]: any };
};

/** The signed-in user from our own session cookie, or from a Supabase session (email login). */
export const getSessionUser = createServerFn({ method: "GET" }).handler(async () => {
  const request = getRequest();
  setResponseHeader("Cache-Control", "private, no-store");
  const session = await getSessionFromRequest(request);
  if (session) {
    try {
      const user = await loadSessionUser(session.uid);
      if (user) {
        return {
          user: {
            id: user.id,
            email: user.email,
            user_metadata: user.user_metadata as { [key: string]: unknown },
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
        return {
          user: {
            id: data.user.id,
            email: data.user.email ?? null,
            user_metadata: (data.user.user_metadata ?? {}) as { [key: string]: unknown },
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

/** Starts the sign-in again from the first provider. */
export const cancelLogin = createServerFn({ method: "POST" }).handler(async () => {
  setResponseHeader("Set-Cookie", clearPendingCookieHeader(getRequest()));
  return { ok: true };
});

/** The last step of signing in for accounts with a PIN. */
export const submitLoginPin = createServerFn({ method: "POST" })
  .inputValidator(z.object({ pin: z.string().regex(/^\d{4,8}$/, "Enter your PIN.") }))
  .handler(async ({ data }) => {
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
