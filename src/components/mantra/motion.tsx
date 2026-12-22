import { useId } from "react";
import { MANTRA_PATH } from "./brand";

/** A headline that arrives word by word, out of a soft blur. Read as one line by screen readers. */
export function WordRise({ text }: { text: string }) {
  return (
    <span className="word-rise">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {text.split(" ").map((w, i) => (
          <span key={`${w}-${i}`}>
            <span className="word" style={{ animationDelay: `${80 + i * 70}ms` }}>
              {w}
            </span>{" "}
          </span>
        ))}
      </span>
    </span>
  );
}

/** Three drops melt together into the Mantra mark, like the home page intro. */
export function MantraLoader({ label }: { label: string }) {
  const goo = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <div className="melt" role="status">
      <svg viewBox="0 0 160 90" width="128" height="72" fill="currentColor" aria-hidden="true">
        <defs>
          <filter id={goo} x="-20%" y="-40%" width="140%" height="180%">
            <feGaussianBlur stdDeviation="5" />
            <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -8" />
          </filter>
        </defs>
        <g filter={`url(#${goo})`}>
          <circle className="melt-drop melt-left" cx="80" cy="45" r="13" />
          <circle className="melt-drop" cx="80" cy="45" r="13" />
          <circle className="melt-drop melt-right" cx="80" cy="45" r="13" />
        </g>
        <g className="melt-mark">
          <path d={MANTRA_PATH} transform="translate(45 23.8) scale(0.06)" />
        </g>
      </svg>
      <span>{label}…</span>
    </div>
  );
}
