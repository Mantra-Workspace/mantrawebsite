import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, CircleHelp, Trash2 } from "lucide-react";

// Mantra's own versions of the browser's built-in bits: the "are you sure" dialog,
// checkboxes and the "save changes" bar. Big rounded blocks, black buttons, one easing curve.

// ------------------------------------------------------------------------- confirm
type ConfirmOptions = {
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};
type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };
let push: ((p: Pending) => void) | null = null;

/** Ask before doing something. Resolves true when they confirm. */
export function confirmed(title: string, options: Omit<ConfirmOptions, "title"> = {}) {
  return new Promise<boolean>((resolve) => {
    if (!push) return resolve(window.confirm(title));
    push({ title, ...options, resolve });
  });
}

/** Mount once near the root. */
export function ConfirmHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    push = (p) => {
      setLeaving(false);
      setPending(p);
    };
    return () => {
      push = null;
    };
  }, []);
  const done = (ok: boolean) => {
    if (!pending) return;
    pending.resolve(ok);
    setLeaving(true);
    window.setTimeout(() => setPending(null), 220);
  };
  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") done(false);
      if (e.key === "Enter") done(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  if (!pending) return null;
  return createPortal(
    <div className={`blk-backdrop ${leaving ? "is-leaving" : ""}`} onMouseDown={() => done(false)}>
      <div
        className="blk-sheet blk-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-label={pending.title}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <span className={`blk-confirm-icon ${pending.danger ? "is-danger" : ""}`} aria-hidden="true">
          {pending.danger ? <Trash2 size={22} /> : <CircleHelp size={22} />}
        </span>
        <h2>{pending.title}</h2>
        {pending.body && <p>{pending.body}</p>}
        <div className="blk-actions">
          <button className="blk-btn blk-btn-soft" onClick={() => done(false)}>
            {pending.cancelLabel ?? "Cancel"}
          </button>
          <button
            className={`blk-btn ${pending.danger ? "blk-btn-danger" : ""}`}
            onClick={() => done(true)}
            autoFocus
          >
            {pending.confirmLabel ?? "Yes, continue"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------------ checkbox
export function Checkbox({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      className={`blk-check ${checked ? "is-on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="blk-check-box" aria-hidden="true">
        <Check size={13} strokeWidth={3} />
      </span>
      {(label || hint) && (
        <span className="blk-check-text">
          {label && <span>{label}</span>}
          {hint && <small>{hint}</small>}
        </span>
      )}
    </button>
  );
}

// ------------------------------------------------------------------------ save bar
/** Floats in from the bottom when there are unsaved changes. */
export function SaveBar({
  dirty,
  saving,
  onSave,
  onDiscard,
  form,
  label = "You have unsaved changes",
}: {
  dirty: boolean;
  saving?: boolean;
  onSave?: () => void;
  onDiscard: () => void;
  /** Submit this form id instead of calling onSave. */
  form?: string;
  label?: string;
}) {
  if (!dirty || typeof document === "undefined") return null;
  return createPortal(
    <div className="blk-savebar" role="status">
      <span>{label}</span>
      <div className="blk-savebar-actions">
        <button type="button" className="blk-btn blk-btn-soft blk-btn-sm" onClick={onDiscard}>
          Discard
        </button>
        <button
          type={form ? "submit" : "button"}
          form={form}
          className="blk-btn blk-btn-sm"
          disabled={saving}
          onClick={form ? undefined : onSave}
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>,
    document.body,
  );
}
