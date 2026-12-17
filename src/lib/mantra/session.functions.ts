import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { anonClient } from "./service.server";
import { clearSessionCookieHeader, getSessionFromRequest, loadSessionUser } from "./oauth.server";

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

/** Clears our own session cookie. */
export const logoutSession = createServerFn({ method: "POST" }).handler(async () => {
  const request = getRequest();
  setResponseHeader("Set-Cookie", clearSessionCookieHeader(request));
  return { ok: true };
});
