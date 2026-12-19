import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A row of digit boxes for a PIN. PINs are 4 to 8 numbers, so it starts with four boxes and
 * adds one as you type, up to eight. Typing moves to the next box, Backspace goes back, and
 * pasting a whole PIN fills every box.
 */
export function PinInput({
  value,
  onChange,
  min = 4,
  max = 8,
  label,
  autoFocus,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  min?: number;
  max?: number;
  label: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  // The box to focus once React has drawn it (a new box appears after typing).
  const want = useRef<number | null>(null);
  const boxes = Math.min(max, Math.max(min, value.length + 1));
  const digits = Array.from({ length: boxes }, (_, i) => value[i] ?? "");

  useEffect(() => {
    if (want.current == null) return;
    refs.current[Math.max(0, Math.min(boxes - 1, want.current))]?.focus();
    want.current = null;
  });

  function change(next: string, focusAt: number) {
    want.current = focusAt;
    onChange(next.replace(/\D/g, "").slice(0, max));
  }

  return (
    <div className="pin-input" role="group" aria-label={label}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          className={`pin-box ${d ? "is-filled" : ""}`}
          type="password"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={1}
          aria-label={`${label}, number ${i + 1}`}
          value={d}
          disabled={disabled}
          autoFocus={autoFocus && i === 0}
          onFocus={(e) => e.target.select()}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, max);
            if (!text) return;
            e.preventDefault();
            change(text, text.length);
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace") {
              e.preventDefault();
              // Delete this digit, or the one before when this box is empty.
              const at = d ? i : i - 1;
              if (at < 0) return;
              change(value.slice(0, at) + value.slice(at + 1), at);
            } else if (e.key === "ArrowLeft") refs.current[Math.max(0, i - 1)]?.focus();
            else if (e.key === "ArrowRight") refs.current[Math.min(boxes - 1, i + 1)]?.focus();
          }}
          onChange={(e) => {
            const n = e.target.value.replace(/\D/g, "").slice(-1);
            if (!n) return;
            // Fill from the first empty box so the PIN never has gaps.
            const at = Math.min(i, value.length);
            change(value.slice(0, at) + n + value.slice(at + 1), at + 1);
          }}
        />
      ))}
    </div>
  );
}

export interface PinField {
  key: string;
  label: string;
}

/**
 * Every PIN screen, in the same style as the "Before you join" sheet: a pill with who you
 * are, a big headline, the boxes, one big button. The button turns into a confirmation
 * for a moment before the sheet closes.
 */
export function PinSheet({
  pill,
  title,
  text,
  fields,
  submitLabel,
  doneLabel,
  danger = false,
  hint,
  onSubmit,
  onCancel,
  onDone,
  cancelLabel = "Cancel",
}: {
  pill: ReactNode;
  title: string;
  text: string;
  fields: PinField[];
  submitLabel: string;
  doneLabel: string;
  danger?: boolean;
  hint?: ReactNode;
  /** Throws an Error with a message to show when it doesn't work. */
  onSubmit: (values: Record<string, string>) => Promise<void>;
  onCancel?: () => void;
  onDone: () => void;
  cancelLabel?: string;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const ready = fields.every((f) => (values[f.key] ?? "").length >= 4);

  async function submit() {
    if (!ready || busy || done) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(values);
      setDone(true);
      window.setTimeout(() => {
        setLeaving(true);
        window.setTimeout(onDone, 240);
      }, 650);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
      setValues({});
      setShake((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`blk-backdrop ${leaving ? "is-leaving" : ""}`}>
      <form
        className="blk-sheet terms-sheet pin-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <span className="terms-pill">{pill}</span>
        <h2>{title}</h2>
        <p className="pin-sheet-text">{text}</p>
        <div className={`pin-sheet-fields ${shake ? "is-shaking" : ""}`} key={shake}>
          {fields.map((f, i) => (
            <div key={f.key} className="pin-sheet-field">
              {fields.length > 1 && <span>{f.label}</span>}
              <PinInput
                value={values[f.key] ?? ""}
                onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))}
                label={f.label}
                autoFocus={i === 0}
                disabled={busy || done}
              />
            </div>
          ))}
        </div>
        {error && (
          <p className="terms-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          className={`blk-btn blk-btn-block terms-agree ${danger && !done ? "blk-btn-danger" : ""} ${done ? "is-done" : ""}`}
          disabled={!ready || busy || done}
        >
          {done ? doneLabel : busy ? "One moment…" : submitLabel}
        </button>
        {onCancel && !done && (
          <button type="button" className="pin-sheet-cancel" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
        )}
        {hint && <p className="pin-sheet-hint">{hint}</p>}
      </form>
    </div>
  );
}

/** The pill at the top of a PIN sheet when there is no signed-in account yet. */
export function NamePill({ name }: { name: string }) {
  return (
    <>
      <span className="pin-pill-initial">{name.slice(0, 1).toUpperCase()}</span>
      {name}
    </>
  );
}
