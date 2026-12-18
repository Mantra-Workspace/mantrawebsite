import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { createPortal } from "react-dom";
import { useMantraAuth } from "./auth-context";
import { STYLE_LABEL, useInbox } from "./inbox";
import { markNotifications, type Notification } from "@/lib/mantra/platform.functions";

/**
 * New notifications pop in at the corner while the site is open: a small black card that
 * slides up, waits a few seconds and slides away. Tapping it opens the link and marks it read.
 */
export function NotificationPopups() {
  const { user } = useMantraAuth();
  const inbox = useInbox(!!user);
  const seen = useRef<Set<string> | null>(null);
  const [shown, setShown] = useState<Notification[]>([]);
  const navigate = useNavigate();
  const mark = useServerFn(markNotifications);
  const client = useQueryClient();

  useEffect(() => {
    const items = inbox.data;
    if (!items) return;
    if (!seen.current) {
      // First load: everything already there is old news.
      seen.current = new Set(items.map((n) => n.id));
      return;
    }
    const fresh = items.filter((n) => !n.read_at && !seen.current!.has(n.id));
    for (const n of items) seen.current.add(n.id);
    if (fresh.length) setShown((s) => [...fresh.slice(0, 3), ...s].slice(0, 3));
  }, [inbox.data]);

  useEffect(() => {
    if (!shown.length) return;
    const t = window.setTimeout(() => setShown((s) => s.slice(0, -1)), 7000);
    return () => window.clearTimeout(t);
  }, [shown]);

  if (!shown.length || typeof document === "undefined") return null;
  return createPortal(
    <div className="popups" aria-live="polite">
      {shown.map((n) => (
        <div key={n.id} className={`popup style-${n.style ?? "info"}`}>
          <button
            type="button"
            className="popup-main"
            onClick={() => {
              setShown((s) => s.filter((x) => x.id !== n.id));
              void mark({ data: { ids: [n.id] } }).then(() =>
                client.invalidateQueries({ queryKey: ["inbox"] }),
              );
              if (n.link) void navigate({ to: n.link as "/" });
            }}
          >
            <span className="popup-tag">
              <span className="style-dot" />
              {n.kind === "broadcast"
                ? `${STYLE_LABEL[n.style ?? "info"]} from Mantra`
                : "New in your inbox"}
            </span>
            <strong>{n.title}</strong>
            {n.body && <small>{n.body}</small>}
          </button>
          <button
            type="button"
            className="popup-close"
            aria-label="Dismiss"
            onClick={() => setShown((s) => s.filter((x) => x.id !== n.id))}
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}
