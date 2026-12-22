import { useEffect, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2 } from "lucide-react";
import { useMantraAuth } from "./auth-context";
import { DiscordIcon, RobloxIcon } from "./brand";
import { MantraLoader } from "./motion";
import { ErrorNote } from "./ui";
import { useDisplayName } from "./user-menu";
import { signInWith, signOut, type Provider } from "@/lib/mantra/oauth";
import { getConnectState, startConnect } from "@/lib/mantra/session.functions";

/** Pages that need an account. Everything else (home, pricing, support…) stays open. */
const NEEDS_ACCOUNT = [
  "/dashboard",
  "/w",
  "/admin",
  "/settings",
  "/verify",
  "/join",
  "/appeal",
  "/mod-cases",
  "/setup",
];

/** People who sign in with email connect Roblox and Discord before anything else opens. */
export function ConnectGate({ children }: { children: ReactNode }) {
  const { user } = useMantraAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const load = useServerFn(getConnectState);
  const asks = !!user?.mustConnect && !user.suspension;
  const here = NEEDS_ACCOUNT.some((p) => path === p || path.startsWith(`${p}/`));
  // The server has the last word: it also knows if they finished a moment ago.
  const state = useQuery({
    queryKey: ["connect-state", user?.id],
    queryFn: () => load(),
    enabled: asks && here,
    staleTime: 60000,
  });
  if (!asks || !here) return <>{children}</>;
  if (state.error)
    return (
      <main className="suspended">
        <ErrorNote error={state.error} />
      </main>
    );
  if (!state.data) return <MantraLoader label="Opening your account" />;
  if (!state.data.needed) return <>{children}</>;
  return <ConnectSheet done={state.data.done} />;
}

const NAMES: Record<Provider, string> = { discord: "Discord", roblox: "Roblox" };
const WHY: Record<Provider, string> = {
  discord: "For your roles, sessions and messages",
  roblox: "For your group, rank and activity",
};

export function ConnectSheet({ done }: { done: { provider: Provider; name: string } | null }) {
  const { name } = useDisplayName();
  const start = useServerFn(startConnect);
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState("");

  // A message from the trip to Discord or Roblox. Read it, then tidy the address bar.
  useEffect(() => {
    const url = new URL(window.location.href);
    const message = url.searchParams.get("connect_error");
    if (!message) return;
    setError(message.slice(0, 300));
    url.searchParams.delete("connect_error");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);
  // Coming back with the browser's back button must not leave a button spinning.
  useEffect(() => {
    const unlock = () => setBusy(null);
    window.addEventListener("pageshow", unlock);
    return () => window.removeEventListener("pageshow", unlock);
  }, []);

  async function connect(p: Provider) {
    setBusy(p);
    setError("");
    try {
      const next = window.location.pathname + window.location.search;
      const r = await start({ data: { next } });
      if (!r.needed) return window.location.reload();
      await signInWith(p, next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
      setBusy(null);
    }
  }

  return (
    <main className="suspended">
      <div className="blk-sheet terms-sheet connect-sheet">
        <span className="terms-pill">{done ? "1 of 2 done" : "Last step"}</span>
        <h2>{done ? "One more to go" : "Connect your accounts"}</h2>
        <p className="ask-text">
          {done
            ? `${NAMES[done.provider]} is connected. Add ${NAMES[done.provider === "discord" ? "roblox" : "discord"]} and you're in.`
            : `Hi ${name}. Mantra works with your Roblox group and your Discord server, so it needs both.`}
        </p>
        <div className="connect-list">
          {(["discord", "roblox"] as const).map((p) => {
            const on = done?.provider === p;
            const Icon = p === "discord" ? DiscordIcon : RobloxIcon;
            return (
              <button
                key={p}
                type="button"
                className={`connect-row ${on ? "is-on" : ""}`}
                disabled={on || !!busy}
                onClick={() => void connect(p)}
              >
                <Icon size={22} />
                <span>
                  <strong>{NAMES[p]}</strong>
                  <small>{on ? done.name : WHY[p]}</small>
                </span>
                {on ? (
                  <Check size={20} strokeWidth={2.6} aria-label="Connected" />
                ) : busy === p ? (
                  <Loader2 size={18} className="spin" aria-label="Opening" />
                ) : (
                  <b>Connect</b>
                )}
              </button>
            );
          })}
        </div>
        {error && (
          <p className="connect-error" role="alert">
            {error}
          </p>
        )}
        <p className="connect-note">You only do this once. We never see those passwords.</p>
        <button type="button" className="pin-sheet-cancel" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </main>
  );
}
