import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, CircleHelp, PenLine, Trash2 } from "lucide-react";

// Mantra's own versions of the browser's built-in bits: the "are you sure" dialog,
// checkboxes and the "save changes" bar. Big rounded blocks, black buttons, one easing curve.

// ------------------------------------------------------------------- confirm & ask
type DialogOptions = {
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Ask for text: shows an input and resolves with what they typed. */
  input?: {
    placeholder?: string;
    initial?: string;
    maxLength?: number;
    /** Must be typed exactly before the button works (for "type the name to delete"). */
    match?: string;
    required?: boolean;
    multiline?: boolean;
  };
};
type Pending = DialogOptions & { resolve: (value: string | null) => void };
let push: ((p: Pending) => void) | null = null;

/** Ask before doing something. Resolves true when they confirm. */
export function confirmed(title: string, options: Omit<DialogOptions, "title" | "input"> = {}) {
  return new Promise<boolean>((resolve) => {
    if (!push) return resolve(window.confirm(title));
    push({ title, ...options, resolve: (v) => resolve(v !== null) });
  });
}

/** Ask for a bit of text. Resolves with the text, or null if they cancel. */
export function asked(
  title: string,
  options: Omit<DialogOptions, "title" | "input"> & { input?: DialogOptions["input"] } = {},
) {
  return new Promise<string | null>((resolve) => {
    if (!push) return resolve(window.prompt(title));
    push({ title, ...options, input: options.input ?? {}, resolve });
  });
}

/** Mount once near the root. */
export function ConfirmHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [text, setText] = useState("");
  useEffect(() => {
    push = (p) => {
      setLeaving(false);
      setText(p.input?.initial ?? "");
      setPending(p);
    };
    return () => {
      push = null;
    };
  }, []);
  const input = pending?.input;
  const blocked =
    !!input &&
    ((input.match !== undefined && text.trim() !== input.match) ||
      (!!input.required && !text.trim()));
  const done = (ok: boolean) => {
    if (!pending) return;
    if (ok && blocked) return;
    pending.resolve(ok ? (input ? text.trim() : "") : null);
    setLeaving(true);
    window.setTimeout(() => setPending(null), 220);
  };
  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") done(false);
      if (e.key === "Enter" && !input?.multiline) done(true);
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
        <span
          className={`blk-confirm-icon ${pending.danger ? "is-danger" : ""}`}
          aria-hidden="true"
        >
          {pending.danger ? (
            <Trash2 size={22} />
          ) : input ? (
            <PenLine size={22} />
          ) : (
            <CircleHelp size={22} />
          )}
        </span>
        <h2>{pending.title}</h2>
        {pending.body && <p>{pending.body}</p>}
        {input &&
          (input.multiline ? (
            <textarea
              className="blk-input"
              rows={3}
              autoFocus
              value={text}
              maxLength={input.maxLength ?? 500}
              placeholder={input.placeholder}
              onChange={(e) => setText(e.target.value)}
            />
          ) : (
            <input
              className="blk-input"
              autoFocus
              value={text}
              maxLength={input.maxLength ?? 200}
              placeholder={input.placeholder ?? input.match}
              onChange={(e) => setText(e.target.value)}
            />
          ))}
        <div className="blk-actions">
          <button className="blk-btn blk-btn-soft" onClick={() => done(false)}>
            {pending.cancelLabel ?? "Cancel"}
          </button>
          <button
            className={`blk-btn ${pending.danger ? "blk-btn-danger" : ""}`}
            onClick={() => done(true)}
            disabled={blocked}
            autoFocus={!input}
          >
            {pending.confirmLabel ?? (input ? "Save" : "Yes, continue")}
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
/**
 * Floats in from the bottom when there are unsaved changes, like Discord's.
 * Bump `shake` to nudge it when someone tries to leave without saving.
 */
export function SaveBar({
  dirty,
  saving,
  onSave,
  onDiscard,
  form,
  shake = 0,
  label = "Careful, you have unsaved changes",
}: {
  dirty: boolean;
  saving?: boolean;
  onSave?: () => void;
  onDiscard: () => void;
  /** Submit this form id instead of calling onSave. */
  form?: string;
  shake?: number;
  label?: string;
}) {
  const [shaking, setShaking] = useState(false);
  useEffect(() => {
    if (!shake) return;
    setShaking(true);
    const t = window.setTimeout(() => setShaking(false), 520);
    return () => window.clearTimeout(t);
  }, [shake]);
  if (!dirty || typeof document === "undefined") return null;
  return createPortal(
    <div className={`blk-savebar ${shaking ? "is-shaking" : ""}`} role="status">
      <span>{shaking ? "Save or reset your changes first" : label}</span>
      <div className="blk-savebar-actions">
        <button type="button" className="blk-savebar-reset" onClick={onDiscard}>
          Reset
        </button>
        <button
          type={form ? "submit" : "button"}
          form={form}
          className="blk-btn blk-btn-sm blk-btn-save"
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
