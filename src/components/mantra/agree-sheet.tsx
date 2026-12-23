import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "./ui";

/** Plain text as people type it: # headings, - lists, everything else is a paragraph. */
export function DocBody({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = (key: string) => {
    if (!list.length) return;
    out.push(
      <ul key={key}>
        {list.map((li, j) => (
          <li key={j}>{li}</li>
        ))}
      </ul>,
    );
    list = [];
  };
  text.split(/\n/).forEach((raw, i) => {
    const line = raw.trimEnd();
    if (!line.trim()) return flush(`ul-${i}`);
    if (/^\s*[-*]\s+/.test(line)) {
      list.push(line.replace(/^\s*[-*]\s+/, ""));
      return;
    }
    flush(`ul-${i}`);
    out.push(
      line.startsWith("#") ? <h3 key={i}>{line.replace(/^#+\s*/, "")}</h3> : <p key={i}>{line}</p>,
    );
  });
  flush("ul-end");
  return <div className="doc-body">{out}</div>;
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Something to read and agree to: a workspace's rules, or a guide for new staff. The button
 * wakes up once they've reached the end.
 */
export function AgreeSheet({
  from,
  icon,
  title,
  intro,
  text,
  agreedAt,
  onAgree,
  onDone,
  onClose,
  closeLabel = "Not now",
  agreeLabel = "I've read this and agree",
  readOnly = false,
}: {
  from: string;
  icon?: string | null;
  title: string;
  intro?: string;
  text: string;
  agreedAt?: string | null;
  onAgree: () => Promise<{ at: string }>;
  onDone?: () => void;
  onClose: () => void;
  closeLabel?: string;
  agreeLabel?: string;
  /** Just to read it again: no button to agree. */
  readOnly?: boolean;
}) {
  const [at, setAt] = useState(agreedAt ?? null);
  const [read, setRead] = useState(!!agreedAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const check = () => {
    const el = box.current;
    if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 24) setRead(true);
  };
  useEffect(() => {
    check(); // a short text has nothing to scroll
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const agree = async () => {
    setBusy(true);
    setError(null);
    try {
      setAt((await onAgree()).at);
      window.setTimeout(() => {
        setLeaving(true);
        window.setTimeout(() => (onDone ?? onClose)(), 240);
      }, 700);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className={`blk-backdrop ${leaving ? "is-leaving" : ""}`}>
      <div
        className="blk-sheet terms-sheet agree-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <span className="terms-pill">
          <Avatar name={from} src={icon ?? null} size={28} />
          {from}
        </span>
        <h2>{title}</h2>
        {intro && <p className="ask-text">{intro}</p>}
        <div className="agree-read" ref={box} onScroll={check} tabIndex={0}>
          <DocBody text={text} />
        </div>
        {error && <p className="terms-error">{error}</p>}
        {!readOnly && (
          <button
            type="button"
            className={`blk-btn blk-btn-block terms-agree ${at ? "is-done" : ""}`}
            disabled={busy || !!at || !read}
            onClick={() => void agree()}
          >
            {at
              ? `Agreed ${fmt(at)}`
              : busy
                ? "One moment…"
                : read
                  ? agreeLabel
                  : "Read to the end first"}
          </button>
        )}
        <button type="button" className="pin-sheet-cancel" onClick={onClose}>
          {agreedAt || readOnly ? "Close" : closeLabel}
        </button>
      </div>
    </div>,
    document.body,
  );
}
