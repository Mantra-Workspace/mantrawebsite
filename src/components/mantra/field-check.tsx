import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert } from "lucide-react";

// Mantra's own "fill this in" message, in place of the browser's grey bubble. Mounted once
// near the root, it works for every form on the site that uses required, minLength and so on.

type Input = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const MARK = "data-needs-fix";

function messageFor(el: Input): string {
  const v = el.validity;
  const type = el instanceof HTMLInputElement ? el.type : "";
  if (v.customError) return el.validationMessage;
  if (v.valueMissing) {
    if (type === "checkbox") return "Tick this box to continue.";
    if (type === "file") return "Choose a file to continue.";
    if (el instanceof HTMLSelectElement || type === "radio") return "Pick one to continue.";
    return "Fill this in to continue.";
  }
  if (type === "email" && v.typeMismatch) return "Enter a full email address, like name@mail.com.";
  if (type === "url" && v.typeMismatch) return "Enter a full link that starts with https://";
  if (v.tooShort && !(el instanceof HTMLSelectElement))
    return `Write at least ${el.minLength} characters. You have ${el.value.length}.`;
  if (v.tooLong && !(el instanceof HTMLSelectElement))
    return `Keep it under ${el.maxLength} characters. You have ${el.value.length}.`;
  if (el instanceof HTMLInputElement) {
    if (v.rangeUnderflow) return `Enter ${el.min} or more.`;
    if (v.rangeOverflow) return `Enter ${el.max} or less.`;
    if (v.badInput) return "Enter a number.";
    if (v.stepMismatch) return "Enter a whole number.";
  }
  if (v.patternMismatch) return el.title || "That doesn't look right. Check it and try again.";
  return el.validationMessage;
}

export function FieldCheck() {
  const [bad, setBad] = useState<{ el: Input; text: string } | null>(null);
  const [spot, setSpot] = useState({ left: 0, top: 0, above: false });

  useEffect(() => {
    // The browser reports every bad field one after another: mark them all, talk about the first.
    let first: Input | null = null;
    let timer = 0;
    const onInvalid = (e: Event) => {
      const el = e.target as Input;
      e.preventDefault();
      el.setAttribute(MARK, "");
      if (first) return;
      first = el;
      timer = window.setTimeout(() => {
        first = null;
        if (!el.isConnected) return;
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: "center" });
        setBad({ el, text: messageFor(el) });
      });
    };
    const onEdit = (e: Event) => {
      (e.target as Element | null)?.removeAttribute?.(MARK);
      setBad((b) => (b && b.el === e.target ? null : b));
    };
    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", onEdit, true);
    document.addEventListener("change", onEdit, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", onEdit, true);
      document.removeEventListener("change", onEdit, true);
    };
  }, []);

  // Stay glued to the field while things move, and go away with it.
  useEffect(() => {
    if (!bad) return;
    let frame = 0;
    const follow = () => {
      if (!bad.el.isConnected) return setBad(null);
      const r = bad.el.getBoundingClientRect();
      const above = r.bottom + 60 > window.innerHeight;
      const left = Math.max(12, Math.min(r.left, window.innerWidth - 292));
      const top = Math.round(above ? r.top - 8 : r.bottom + 8);
      setSpot((s) =>
        s.left === left && s.top === top && s.above === above ? s : { left, top, above },
      );
      frame = requestAnimationFrame(follow);
    };
    follow();
    const close = () => setBad(null);
    bad.el.addEventListener("blur", close);
    return () => {
      cancelAnimationFrame(frame);
      bad.el.removeEventListener("blur", close);
    };
  }, [bad]);

  if (!bad) return null;
  return createPortal(
    <div
      className={`field-check ${spot.above ? "is-above" : ""}`}
      style={{ left: spot.left, top: spot.top }}
      role="alert"
    >
      <span key={bad.text}>
        <CircleAlert size={16} strokeWidth={2.2} aria-hidden="true" />
        {bad.text}
      </span>
    </div>,
    document.body,
  );
}
