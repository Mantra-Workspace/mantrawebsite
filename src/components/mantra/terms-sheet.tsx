import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMantraAuth } from "./auth-context";
import { LinkedAvatar, useDisplayName } from "./user-menu";
import { acceptTerms } from "@/lib/mantra/platform.functions";

/** The short version people agree to when they join. The full text is on /terms and /privacy. */
const POINTS: [string, string][] = [
  [
    "Your accounts.",
    "You log in with Discord or Roblox. We keep your user ID, username and picture so your workspaces know who you are. We never see your passwords.",
  ],
  [
    "Your workspace, your rules.",
    "Workspace owners decide who joins and what staff can do. What happens inside a workspace is up to the people who run it.",
  ],
  [
    "Play fair.",
    "Don't use Mantra to scam, harass or impersonate anyone, or to get around a Roblox or Discord ban. We can suspend accounts and workspaces that do.",
  ],
  [
    "Activity and messages.",
    "If your group turns it on, Mantra counts your time in game and how often you chat in their Discord server. It counts messages, it never reads them.",
  ],
  [
    "Plans.",
    "Free stays free. Paid plans are monthly and you can cancel any time. Prices are on the pricing page.",
  ],
  ["Leaving.", "Ask in Support Central and we delete your account and what's linked to it."],
];

const SKIP = ["/terms", "/privacy", "/auth"];

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Shown once, right after someone signs in for the first time. */
export function TermsGate() {
  const { user } = useMantraAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [doneAt, setDoneAt] = useState<string | null>(null);
  const accepted = (user?.user_metadata?.["terms_accepted_at"] as string | undefined) ?? doneAt;
  if (!user || accepted || SKIP.some((p) => path.startsWith(p))) return null;
  return <TermsSheet onAgreed={setDoneAt} />;
}

export function TermsSheet({
  agreedAt,
  onAgreed,
  onClose,
}: {
  agreedAt?: string | null;
  onAgreed?: (at: string) => void;
  onClose?: () => void;
}) {
  const { name } = useDisplayName();
  const { user } = useMantraAuth();
  const handle = String(user?.user_metadata?.["preferred_username"] ?? name);
  const accept = useServerFn(acceptTerms);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState<string | null>(agreedAt ?? null);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Lock page scroll while the sheet is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Escape closes it when it's only being read again, never the first time.
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const finish = (stamp: string) => {
    setAt(stamp);
    window.setTimeout(() => {
      setLeaving(true);
      window.setTimeout(() => (onAgreed ? onAgreed(stamp) : onClose?.()), 240);
    }, 650);
  };

  return (
    <div
      className={`blk-backdrop ${leaving ? "is-leaving" : ""}`}
      onMouseDown={() => at && onClose?.()}
    >
      <div
        className="blk-sheet terms-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Before you join Mantra"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <span className="terms-pill">
          <LinkedAvatar name={name} size={32} />@{handle}
        </span>
        <h2>Before you join Mantra</h2>
        <div className="terms-scroll">
          {POINTS.map(([title, text], i) => (
            <p key={title}>
              <strong>
                {i + 1}. {title}
              </strong>{" "}
              {text}
            </p>
          ))}
          <p className="terms-more">
            The full <Link to="/terms">Terms of Service</Link> and{" "}
            <Link to="/privacy">Privacy Policy</Link> have the details.
          </p>
        </div>
        {error && <p className="terms-error">{error}</p>}
        <button
          className={`blk-btn blk-btn-block terms-agree ${at ? "is-done" : ""}`}
          disabled={busy || !!at}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const r = await accept();
              finish(r.at);
            } catch (e) {
              setError(e instanceof Error ? e.message : "That didn't save. Try again.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {at ? `Agreed ${fmt(at)}` : busy ? "One moment…" : "I agree"}
        </button>
      </div>
    </div>
  );
}
