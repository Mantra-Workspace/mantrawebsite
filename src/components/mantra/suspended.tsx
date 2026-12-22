import type { ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useMantraAuth } from "./auth-context";
import { LinkedAvatar, useDisplayName } from "./user-menu";
import { signOut } from "@/lib/mantra/oauth";

/** Pages a suspended person can still open: to appeal, and to read the rules. */
const OPEN = ["/support", "/terms", "/privacy", "/help", "/auth"];

/** Shows a suspended person why, for how long, and how to appeal. The server blocks the rest. */
export function SuspendedGate({ children }: { children: ReactNode }) {
  const { user } = useMantraAuth();
  const { name } = useDisplayName();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const s = user?.suspension;
  if (!s || OPEN.some((p) => path === p || path.startsWith(`${p}/`))) return <>{children}</>;
  return (
    <main className="suspended">
      <div className="blk-sheet terms-sheet" role="alert">
        <span className="terms-pill">
          <LinkedAvatar name={name} size={32} />
          {name}
        </span>
        <h2>Your account is suspended</h2>
        <p className="ask-text">
          {s.until
            ? `You can use Mantra again on ${new Date(s.until).toLocaleString([], { dateStyle: "long", timeStyle: "short" })}.`
            : "It stays this way until the Mantra team lifts it."}
        </p>
        {s.reason && (
          <blockquote className="ask-quote">
            <small>Reason</small>
            {s.reason}
          </blockquote>
        )}
        <Link
          to="/support"
          search={{ topic: "account" }}
          className="blk-btn blk-btn-block terms-agree"
        >
          Appeal in Support
        </Link>
        <button type="button" className="pin-sheet-cancel" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </main>
  );
}
