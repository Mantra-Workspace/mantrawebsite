import { useRef } from "react";

/**
 * A row of digit boxes for a PIN. Typing moves to the next box, Backspace goes back, and
 * pasting a whole PIN fills every box.
 */
export function PinInput({
  value,
  onChange,
  length = 4,
  label,
  autoFocus,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  length?: number;
  label: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? "");
  const focus = (i: number) => refs.current[Math.max(0, Math.min(length - 1, i))]?.focus();

  function setAt(i: number, d: string) {
    const next = (value.slice(0, i) + d + value.slice(i + 1)).slice(0, length);
    onChange(next.replace(/\D/g, ""));
  }

  return (
    <div className="pin-input" role="group" aria-label={label}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          className="pin-box"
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
            const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
            if (!text) return;
            e.preventDefault();
            onChange(text);
            focus(text.length);
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !d && i > 0) {
              e.preventDefault();
              setAt(i - 1, "");
              focus(i - 1);
            } else if (e.key === "ArrowLeft") focus(i - 1);
            else if (e.key === "ArrowRight") focus(i + 1);
          }}
          onChange={(e) => {
            const n = e.target.value.replace(/\D/g, "").slice(-1);
            if (!n) {
              setAt(i, "");
              return;
            }
            // Fill from the first empty box so the PIN never has gaps.
            const at = Math.min(i, value.length);
            setAt(at, n);
            focus(at + 1);
          }}
        />
      ))}
    </div>
  );
}
