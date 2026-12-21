import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, Loader2, Inbox } from "lucide-react";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { Switch as GlassSwitch } from "@/components/liquid-glass/controls/Switch";

/** Adds `is-visible` to children with `.reveal` once they scroll into view. */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = root.querySelectorAll<HTMLElement>(".reveal");
    if (typeof IntersectionObserver === "undefined") {
      items.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("is-visible");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    );
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return ref;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string | undefined;
  children: ReactNode;
  wide?: boolean;
}) {
  if (typeof document === "undefined") return null;
  return (
    <GlassDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <GlassDialogContent
        className={`modal modal-glass rounded-[24px] ${wide ? "modal-wide" : ""}`}
      >
        <div className="modal-head">
          <div>
            <GlassDialogTitle className="modal-glass-title">{title}</GlassDialogTitle>
            {description && (
              <GlassDialogDescription className="modal-glass-desc">
                {description}
              </GlassDialogDescription>
            )}
          </div>
          <GlassDialogClose className="icon-btn modal-glass-close" aria-label="Close">
            <X size={18} />
          </GlassDialogClose>
        </div>
        {children}
      </GlassDialogContent>
    </GlassDialog>
  );
}

export function Field({
  label,
  hint,
  children,
  block = false,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  /** Use for custom controls (dropdowns, date pickers): renders a div instead of a label. */
  block?: boolean;
}) {
  const Tag = block ? "div" : "label";
  return (
    <Tag className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </Tag>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <span className="toggle-glass" role="group" aria-label={label}>
      <GlassSwitch
        checked={checked}
        onChange={onChange}
        label=""
        size="sm"
        disabled={!!disabled}
      />
    </span>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="spinner-row" role="status">
      <Loader2 size={18} className="spin" />
      <span>{label}…</span>
    </div>
  );
}

export function Empty({
  icon,
  title,
  text,
  action,
}: {
  icon?: ReactNode;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">{icon ?? <Inbox size={22} />}</span>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : "Something went wrong.";
  const pending = message.includes("database update pending");
  return (
    <div className={`note ${pending ? "note-warn" : "note-error"}`} role="alert">
      <strong>{pending ? "Almost there" : "Something went wrong"}</strong>
      <span>{message}</span>
    </div>
  );
}

export function Avatar({
  name,
  src,
  size = 32,
}: {
  name: string;
  src?: string | null;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {src && !broken ? (
        <img src={src} alt="" onError={() => setBroken(true)} />
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

export function PageHeader({
  eyebrow,
  title,
  text,
  actions,
}: {
  eyebrow?: string;
  title: string;
  text?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function formatMinutes(m: number) {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h}h ${mm.toString().padStart(2, "0")}m` : `${mm}m`;
}

export function timeAgo(iso: string) {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function DateTile({ iso }: { iso: string }) {
  const d = new Date(iso);
  return (
    <span className="date-tile">
      <small>{d.toLocaleString([], { month: "short" })}</small>
      <strong>{d.getDate()}</strong>
    </span>
  );
}
