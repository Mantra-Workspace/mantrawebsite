import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { getSessionUser } from "@/lib/mantra/session.functions";
import { hasBoth } from "@/lib/mantra/connected";
import { activeSuspension, readModeration, type Suspension } from "@/lib/mantra/account-mod";

export type MantraUser = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
  suspension?: Suspension | null;
  /** An email account that may still have to connect Roblox and Discord. */
  mustConnect?: boolean;
  identities?: { provider: string; id: string; identity_data?: { [key: string]: unknown } }[];
};

/** Email sign-ins come straight from Supabase, so read their standing from the login record. */
function fromSupabase(user: unknown): MantraUser | null {
  if (!user) return null;
  const u = user as MantraUser & { app_metadata?: unknown };
  return {
    ...u,
    suspension: activeSuspension(readModeration(u.app_metadata)),
    mustConnect: !hasBoth(u.app_metadata),
  };
}

const AuthContext = createContext<{ user: MantraUser | null; ready: boolean }>({
  user: null,
  ready: false,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<MantraUser | null>(null);
  const [ready, setReady] = useState(false);
  const queryClient = useQueryClient();
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        setUser(null);
        queryClient.clear();
        router.invalidate();
      }
      if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        setUser(fromSupabase(session?.user));
        queryClient.invalidateQueries();
        router.invalidate();
      }
    });

    (async () => {
      let nextUser: MantraUser | null = null;
      try {
        const res = await getSessionUser();
        nextUser = res.user ?? null;
        if ("ended" in res && res.ended) await supabase.auth.signOut({ scope: "local" });
      } catch {
        /* fall back to the Supabase session below */
      }
      if (!nextUser) {
        try {
          const { data } = await supabase.auth.getUser();
          nextUser = fromSupabase(data.user);
        } catch {
          /* not signed in */
        }
      }
      if (!cancelled) {
        setUser(nextUser);
        setReady(true);
      }
    })();

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [queryClient, router]);

  return <AuthContext.Provider value={{ user, ready }}>{children}</AuthContext.Provider>;
}

export const useMantraAuth = () => useContext(AuthContext);
